#include "../src/hald.h"

#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

static void test_json_and_validation(void) {
  const char *sample = "{\"id\":42,\"method\":\"pty_resize\",\"cols\":120,\"muted\":true}";
  int64_t id = 0, cols = 0;
  bool muted = false;
  char method[64];

  assert(hald_json_get_int(sample, "id", &id) && id == 42);
  assert(hald_json_get_int(sample, "cols", &cols) && cols == 120);
  assert(hald_json_get_bool(sample, "muted", &muted) && muted == true);
  assert(hald_json_get_string(sample, "method", method, sizeof(method)));
  assert(strcmp(method, "pty_resize") == 0);

  assert(hald_is_safe_id("firefox-esr_1.0") == true);
  assert(hald_is_safe_id("../etc/passwd") == false);
  assert(hald_is_safe_id("a;rm -rf") == false);
  assert(hald_is_safe_rel_path("Documents/notes.md") == true);
  assert(hald_is_safe_rel_path("..\\evil") == false);
  assert(hald_is_safe_rel_path("a/../b") == false);
}

static void test_base64_roundtrip(void) {
  const uint8_t raw[] = {0x1b, '[', '3', '2', 'm', 'n', 'O', 'S', '\n', 0x00, 0xff};
  char enc[64];
  uint8_t dec[64];
  size_t elen = hald_base64_encode(raw, sizeof(raw), enc, sizeof(enc));
  assert(elen > 0);
  int dlen = hald_base64_decode(enc, dec, sizeof(dec));
  assert(dlen == (int)sizeof(raw));
  assert(memcmp(raw, dec, sizeof(raw)) == 0);
}

static void test_real_proc_metrics_and_list(void) {
  HaldCpuSample prev = {0, 0};
  assert(hald_sample_cpu(&prev) == true);
  assert(prev.total_ticks > 0);

  HaldSysMetrics m;
  assert(hald_read_sys_metrics(&prev, &m) == true);
  assert(m.cpu_cores >= 1);
  assert(m.ram_total_bytes > 0);
  assert(m.uptime_seconds > 0.0);

  HaldProcEntry procs[16];
  int count = hald_list_processes(procs, 16);
  assert(count >= 1);
  assert(procs[0].pid > 0);

  char err[128];
  assert(hald_signal_process(1, "SIGKILL", err, sizeof(err)) == false);
}

static void test_live_daemon_pty_and_unix_socket(void) {
  char sock_path[128];
  snprintf(sock_path, sizeof(sock_path), "/tmp/nos-hald-test-%d.sock", (int)getpid());
  unlink(sock_path);

  pid_t daemon_pid = fork();
  assert(daemon_pid >= 0);
  if (daemon_pid == 0) {
    char *const argv[] = {"./nos-hald", "--socket", sock_path, NULL};
    execv("./nos-hald", argv);
    _exit(127);
  }

  int fd = -1;
  for (int i = 0; i < 40; i++) {
    struct stat st;
    if (stat(sock_path, &st) == 0) {
      assert((st.st_mode & 0777) == 0600);
      fd = socket(AF_UNIX, SOCK_STREAM, 0);
      struct sockaddr_un addr;
      memset(&addr, 0, sizeof(addr));
      addr.sun_family = AF_UNIX;
      size_t sp_len = strlen(sock_path);
      assert(sp_len < sizeof(addr.sun_path));
      memcpy(addr.sun_path, sock_path, sp_len + 1);
      if (connect(fd, (struct sockaddr *)&addr, sizeof(addr)) == 0) break;
      close(fd);
      fd = -1;
    }
    usleep(25000);
  }
  assert(fd >= 0);

  const char *ping_req = "{\"id\":1,\"method\":\"ping\"}\n";
  assert(write(fd, ping_req, strlen(ping_req)) > 0);

  char buf[8192];
  ssize_t n = read(fd, buf, sizeof(buf) - 1);
  assert(n > 0);
  buf[n] = '\0';
  assert(strstr(buf, "\"ok\":true") != NULL);
  assert(strstr(buf, HALD_VERSION) != NULL);

  const char *pty_req = "{\"id\":2,\"method\":\"pty_spawn\",\"cols\":80,\"rows\":24}\n";
  assert(write(fd, pty_req, strlen(pty_req)) > 0);
  usleep(50000);
  n = read(fd, buf, sizeof(buf) - 1);
  assert(n > 0);
  buf[n] = '\0';
  int64_t pty_id = 0;
  assert(hald_json_get_int(buf, "ptyId", &pty_id) && pty_id >= 1);

  const uint8_t cmd[] = "echo NOS_C_PTY_OK; exit\n";
  char cmd_b64[128];
  hald_base64_encode(cmd, sizeof(cmd) - 1, cmd_b64, sizeof(cmd_b64));
  char input_req[256];
  snprintf(input_req, sizeof(input_req),
           "{\"id\":3,\"method\":\"pty_input\",\"ptyId\":%lld,\"dataB64\":\"%s\"}\n",
           (long long)pty_id, cmd_b64);
  assert(write(fd, input_req, strlen(input_req)) > 0);

  bool saw_marker = false;
  for (int i = 0; i < 40; i++) {
    usleep(30000);
    n = read(fd, buf, sizeof(buf) - 1);
    if (n <= 0) continue;
    buf[n] = '\0';
    char *line = strtok(buf, "\n");
    while (line) {
      char out_b64[8192];
      if (hald_json_get_string(line, "dataB64", out_b64, sizeof(out_b64))) {
        uint8_t decoded[4096];
        int dlen = hald_base64_decode(out_b64, decoded, sizeof(decoded) - 1);
        if (dlen > 0) {
          decoded[dlen] = '\0';
          if (strstr((char *)decoded, "NOS_C_PTY_OK") != NULL) {
            saw_marker = true;
          }
        }
      }
      line = strtok(NULL, "\n");
    }
    if (saw_marker) break;
  }
  assert(saw_marker == true);

  close(fd);
  kill(daemon_pid, SIGTERM);
  waitpid(daemon_pid, NULL, 0);
  unlink(sock_path);
}

int main(void) {
  test_json_and_validation();
  test_base64_roundtrip();
  test_real_proc_metrics_and_list();
  test_live_daemon_pty_and_unix_socket();
  printf("PASS: all nos-hald C11 unit and live PTY/Unix-socket tests succeeded.\n");
  return 0;
}
