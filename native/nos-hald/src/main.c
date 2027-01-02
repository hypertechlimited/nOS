#include "hald.h"

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

typedef struct {
  int fd;
  bool active;
  size_t rx_len;
  char rx_buf[HALD_RX_BUF_SIZE];
} HaldClient;

static volatile sig_atomic_t g_running = 1;
static int g_epoll_fd = -1;
static int g_listen_fd = -1;
static char g_sock_path[256] = {0};
static HaldClient g_clients[HALD_MAX_CLIENTS];
static HaldPtySession g_ptys[HALD_MAX_PTYS];
static HaldCpuSample g_prev_cpu = {0, 0};

static void on_sig(int sig) {
  (void)sig;
  g_running = 0;
}

static bool write_all(int fd, const char *data, size_t len) {
  size_t off = 0;
  while (off < len) {
    ssize_t n = write(fd, data + off, len - off);
    if (n < 0) {
      if (errno == EINTR) continue;
      if (errno == EAGAIN || errno == EWOULDBLOCK) continue;
      return false;
    }
    off += (size_t)n;
  }
  return true;
}

static void send_err(int fd, int64_t id, const char *msg) {
  char esc[512];
  hald_json_escape(msg, esc, sizeof(esc));
  char out[768];
  int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":false,\"error\":\"%s\"}\n",
                   (long long)id, esc);
  if (n > 0) (void)write_all(fd, out, (size_t)n);
}

static void handle_line(HaldClient *c, const char *line) {
  int64_t id = 0;
  (void)hald_json_get_int(line, "id", &id);
  char method[64];
  if (!hald_json_get_string(line, "method", method, sizeof(method))) {
    send_err(c->fd, id, "Missing RPC method");
    return;
  }

  if (strcmp(method, "ping") == 0) {
    char wl[64];
    bool labwc = false;
    bool wl_active = hald_wayland_status(wl, sizeof(wl), &labwc);
    char wl_esc[128];
    hald_json_escape(wl, wl_esc, sizeof(wl_esc));
    char out[512];
    int n = snprintf(out, sizeof(out),
                     "{\"id\":%lld,\"ok\":true,\"result\":{\"version\":\"%s\",\"pid\":%d,"
                     "\"waylandActive\":%s,\"waylandDisplay\":\"%s\",\"labwc\":%s}}\n",
                     (long long)id, HALD_VERSION, (int)getpid(),
                     wl_active ? "true" : "false", wl_esc, labwc ? "true" : "false");
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "metrics") == 0) {
    HaldSysMetrics m;
    hald_read_sys_metrics(&g_prev_cpu, &m);
    HaldCgroupStatus cg;
    hald_cgroup_probe(&cg);
    char cg_esc[512];
    hald_json_escape(cg.controllers, cg_esc, sizeof(cg_esc));
    char out[1024];
    int n = snprintf(
        out, sizeof(out),
        "{\"id\":%lld,\"ok\":true,\"result\":{\"cpuPercent\":%.1f,\"cpuCores\":%d,"
        "\"ramTotalBytes\":%llu,\"ramAvailableBytes\":%llu,\"ramUsedBytes\":%llu,"
        "\"ramPercent\":%.1f,\"swapTotalBytes\":%llu,\"swapFreeBytes\":%llu,"
        "\"uptimeSeconds\":%.1f,\"loadAvg\":[%.2f,%.2f,%.2f],"
        "\"cgroupV2\":%s,\"cgroupControllers\":\"%s\",\"cgroupMemoryBytes\":%llu}}\n",
        (long long)id, m.cpu_percent, m.cpu_cores,
        (unsigned long long)m.ram_total_bytes, (unsigned long long)m.ram_available_bytes,
        (unsigned long long)m.ram_used_bytes, m.ram_percent,
        (unsigned long long)m.swap_total_bytes, (unsigned long long)m.swap_free_bytes,
        m.uptime_seconds, m.load_1m, m.load_5m, m.load_15m,
        cg.cgroup_v2_available ? "true" : "false", cg_esc,
        (unsigned long long)cg.memory_current_bytes);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "procs") == 0) {
    int64_t limit = 40;
    (void)hald_json_get_int(line, "limit", &limit);
    if (limit < 1) limit = 1;
    if (limit > 120) limit = 120;

    HaldProcEntry *procs = calloc((size_t)limit, sizeof(HaldProcEntry));
    if (!procs) {
      send_err(c->fd, id, "Out of memory");
      return;
    }
    int count = hald_list_processes(procs, (int)limit);

    char *out = malloc(HALD_TX_BUF_SIZE);
    if (!out) {
      free(procs);
      send_err(c->fd, id, "Out of memory");
      return;
    }
    size_t pos = (size_t)snprintf(out, HALD_TX_BUF_SIZE, "{\"id\":%lld,\"ok\":true,\"result\":{\"processes\":[",
                                  (long long)id);
    for (int i = 0; i < count && pos + 256 < HALD_TX_BUF_SIZE; i++) {
      char name_esc[140];
      hald_json_escape(procs[i].name, name_esc, sizeof(name_esc));
      pos += (size_t)snprintf(
          out + pos, HALD_TX_BUF_SIZE - pos,
          "%s{\"pid\":%d,\"ppid\":%d,\"name\":\"%s\",\"state\":\"%c\","
          "\"nice\":%d,\"rssBytes\":%llu,\"cpuTicks\":%llu,\"uid\":%u}",
          i > 0 ? "," : "", procs[i].pid, procs[i].ppid, name_esc, procs[i].state,
          procs[i].nice_val, (unsigned long long)procs[i].rss_bytes,
          (unsigned long long)(procs[i].utime_ticks + procs[i].stime_ticks), procs[i].uid);
    }
    pos += (size_t)snprintf(out + pos, HALD_TX_BUF_SIZE - pos, "]}}\n");
    (void)write_all(c->fd, out, pos);
    free(out);
    free(procs);
    return;
  }

  if (strcmp(method, "proc_signal") == 0) {
    int64_t pid = 0;
    char sig[24];
    char err[256];
    if (!hald_json_get_int(line, "pid", &pid) || !hald_json_get_string(line, "signal", sig, sizeof(sig))) {
      send_err(c->fd, id, "pid and signal are required");
      return;
    }
    if (!hald_signal_process((int)pid, sig, err, sizeof(err))) {
      send_err(c->fd, id, err);
      return;
    }
    char out[128];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"pid\":%lld}}\n",
                     (long long)id, (long long)pid);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "proc_renice") == 0) {
    int64_t pid = 0, nice_val = 0;
    char err[256];
    if (!hald_json_get_int(line, "pid", &pid) || !hald_json_get_int(line, "nice", &nice_val)) {
      send_err(c->fd, id, "pid and nice are required");
      return;
    }
    if (!hald_renice_process((int)pid, (int)nice_val, err, sizeof(err))) {
      send_err(c->fd, id, err);
      return;
    }
    char out[128];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"pid\":%lld,\"nice\":%lld}}\n",
                     (long long)id, (long long)pid, (long long)nice_val);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "hal_probe") == 0) {
    HaldBatteryInfo bat;
    hald_read_battery(&bat);
    HaldNetIface ifaces[16];
    int n_if = hald_list_net_ifaces(ifaces, 16);
    int vol = 0;
    bool muted = false;
    bool audio_ok = hald_audio_get(&vol, &muted);
    char bat_st[64], bat_name[128];
    hald_json_escape(bat.status, bat_st, sizeof(bat_st));
    hald_json_escape(bat.supply_name, bat_name, sizeof(bat_name));

    char out[4096];
    size_t pos = (size_t)snprintf(
        out, sizeof(out),
        "{\"id\":%lld,\"ok\":true,\"result\":{\"battery\":{\"present\":%s,\"capacity\":%d,"
        "\"status\":\"%s\",\"acOnline\":%s,\"name\":\"%s\"},"
        "\"audio\":{\"available\":%s,\"volumePct\":%d,\"muted\":%s},\"net\":[",
        (long long)id, bat.present ? "true" : "false", bat.capacity_pct, bat_st,
        bat.ac_online ? "true" : "false", bat_name,
        audio_ok ? "true" : "false", vol, muted ? "true" : "false");

    for (int i = 0; i < n_if && pos + 192 < sizeof(out); i++) {
      char nesc[64], oesc[32];
      hald_json_escape(ifaces[i].name, nesc, sizeof(nesc));
      hald_json_escape(ifaces[i].operstate, oesc, sizeof(oesc));
      pos += (size_t)snprintf(
          out + pos, sizeof(out) - pos,
          "%s{\"name\":\"%s\",\"state\":\"%s\",\"wireless\":%s,\"rxBytes\":%llu,\"txBytes\":%llu}",
          i > 0 ? "," : "", nesc, oesc, ifaces[i].is_wireless ? "true" : "false",
          (unsigned long long)ifaces[i].rx_bytes, (unsigned long long)ifaces[i].tx_bytes);
    }
    pos += (size_t)snprintf(out + pos, sizeof(out) - pos, "]}}\n");
    (void)write_all(c->fd, out, pos);
    return;
  }

  if (strcmp(method, "desktop_apps") == 0) {
    HaldDesktopApp *apps = calloc(64, sizeof(HaldDesktopApp));
    if (!apps) {
      send_err(c->fd, id, "Out of memory");
      return;
    }
    int count = hald_scan_desktop_apps(apps, 64);
    char *out = malloc(HALD_TX_BUF_SIZE);
    if (!out) {
      free(apps);
      send_err(c->fd, id, "Out of memory");
      return;
    }
    size_t pos = (size_t)snprintf(out, HALD_TX_BUF_SIZE, "{\"id\":%lld,\"ok\":true,\"result\":{\"apps\":[",
                                  (long long)id);
    for (int i = 0; i < count && pos + 512 < HALD_TX_BUF_SIZE; i++) {
      char id_e[192], nm_e[256], ic_e[256], cat_e[256];
      hald_json_escape(apps[i].id, id_e, sizeof(id_e));
      hald_json_escape(apps[i].name, nm_e, sizeof(nm_e));
      hald_json_escape(apps[i].icon, ic_e, sizeof(ic_e));
      hald_json_escape(apps[i].categories, cat_e, sizeof(cat_e));
      pos += (size_t)snprintf(out + pos, HALD_TX_BUF_SIZE - pos,
                              "%s{\"id\":\"%s\",\"name\":\"%s\",\"icon\":\"%s\",\"categories\":\"%s\"}",
                              i > 0 ? "," : "", id_e, nm_e, ic_e, cat_e);
    }
    pos += (size_t)snprintf(out + pos, HALD_TX_BUF_SIZE - pos, "]}}\n");
    (void)write_all(c->fd, out, pos);
    free(out);
    free(apps);
    return;
  }

  if (strcmp(method, "launch_app") == 0) {
    char desktop_id[96];
    char err[256];
    if (!hald_json_get_string(line, "desktopId", desktop_id, sizeof(desktop_id))) {
      send_err(c->fd, id, "desktopId is required");
      return;
    }
    pid_t launched = 0;
    if (!hald_launch_desktop_app(desktop_id, &launched, err, sizeof(err))) {
      send_err(c->fd, id, err);
      return;
    }
    char out[128];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"pid\":%d}}\n",
                     (long long)id, (int)launched);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "power_action") == 0) {
    char action[32], err[256];
    if (!hald_json_get_string(line, "action", action, sizeof(action))) {
      send_err(c->fd, id, "action is required");
      return;
    }
    if (!hald_power_action(action, err, sizeof(err))) {
      send_err(c->fd, id, err);
      return;
    }
    char out[128];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"dispatched\":true}}\n",
                     (long long)id);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "audio_set") == 0) {
    int64_t vol = -1;
    bool mute = false;
    int mute_arg = -1;
    (void)hald_json_get_int(line, "volumePct", &vol);
    if (hald_json_get_bool(line, "muted", &mute)) mute_arg = mute ? 1 : 0;
    char err[256];
    if (!hald_audio_set((int)vol, mute_arg, err, sizeof(err))) {
      send_err(c->fd, id, err);
      return;
    }
    char out[128];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"updated\":true}}\n",
                     (long long)id);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "cgroup_freeze") == 0) {
    char app_id[96], err[256];
    bool freeze = true;
    if (!hald_json_get_string(line, "appId", app_id, sizeof(app_id))) {
      send_err(c->fd, id, "appId is required");
      return;
    }
    (void)hald_json_get_bool(line, "freeze", &freeze);
    if (!hald_cgroup_freeze_app(app_id, freeze, err, sizeof(err))) {
      send_err(c->fd, id, err);
      return;
    }
    char out[128];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"frozen\":%s}}\n",
                     (long long)id, freeze ? "true" : "false");
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "pty_spawn") == 0) {
    char cwd[256] = {0};
    char err[256];
    int64_t cols = 80, rows = 24;
    (void)hald_json_get_string(line, "cwd", cwd, sizeof(cwd));
    (void)hald_json_get_int(line, "cols", &cols);
    (void)hald_json_get_int(line, "rows", &rows);
    int pty_id = hald_pty_spawn(g_ptys, HALD_MAX_PTYS, c->fd, cwd, (int)cols, (int)rows, err, sizeof(err));
    if (pty_id < 0) {
      send_err(c->fd, id, err);
      return;
    }
    HaldPtySession *s = hald_pty_find_by_id(g_ptys, HALD_MAX_PTYS, pty_id);
    if (s && s->master_fd >= 0) {
      struct epoll_event ev;
      memset(&ev, 0, sizeof(ev));
      ev.events = EPOLLIN | EPOLLHUP;
      ev.data.fd = s->master_fd;
      epoll_ctl(g_epoll_fd, EPOLL_CTL_ADD, s->master_fd, &ev);
    }
    char out[160];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"ptyId\":%d,\"pid\":%d}}\n",
                     (long long)id, pty_id, s ? (int)s->child_pid : -1);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "pty_input") == 0) {
    int64_t pty_id = 0;
    char b64[16384];
    if (!hald_json_get_int(line, "ptyId", &pty_id) ||
        !hald_json_get_string(line, "dataB64", b64, sizeof(b64))) {
      send_err(c->fd, id, "ptyId and dataB64 are required");
      return;
    }
    HaldPtySession *s = hald_pty_find_by_id(g_ptys, HALD_MAX_PTYS, (int)pty_id);
    if (!s || s->client_fd != c->fd) {
      send_err(c->fd, id, "PTY session not found");
      return;
    }
    uint8_t raw[12288];
    int raw_len = hald_base64_decode(b64, raw, sizeof(raw));
    if (raw_len < 0) {
      send_err(c->fd, id, "Invalid base64 payload");
      return;
    }
    if (!hald_pty_write(s, raw, (size_t)raw_len)) {
      send_err(c->fd, id, "PTY write failed");
      return;
    }
    char out[96];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"written\":%d}}\n",
                     (long long)id, raw_len);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "pty_resize") == 0) {
    int64_t pty_id = 0, cols = 80, rows = 24;
    if (!hald_json_get_int(line, "ptyId", &pty_id)) {
      send_err(c->fd, id, "ptyId is required");
      return;
    }
    (void)hald_json_get_int(line, "cols", &cols);
    (void)hald_json_get_int(line, "rows", &rows);
    HaldPtySession *s = hald_pty_find_by_id(g_ptys, HALD_MAX_PTYS, (int)pty_id);
    if (!s || s->client_fd != c->fd) {
      send_err(c->fd, id, "PTY session not found");
      return;
    }
    hald_pty_resize(s, (int)cols, (int)rows);
    char out[96];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"cols\":%d,\"rows\":%d}}\n",
                     (long long)id, s->cols, s->rows);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  if (strcmp(method, "pty_close") == 0) {
    int64_t pty_id = 0;
    if (!hald_json_get_int(line, "ptyId", &pty_id)) {
      send_err(c->fd, id, "ptyId is required");
      return;
    }
    HaldPtySession *s = hald_pty_find_by_id(g_ptys, HALD_MAX_PTYS, (int)pty_id);
    if (!s || s->client_fd != c->fd) {
      send_err(c->fd, id, "PTY session not found");
      return;
    }
    if (s->master_fd >= 0) epoll_ctl(g_epoll_fd, EPOLL_CTL_DEL, s->master_fd, NULL);
    hald_pty_close(s);
    char out[96];
    int n = snprintf(out, sizeof(out), "{\"id\":%lld,\"ok\":true,\"result\":{\"closed\":true}}\n",
                     (long long)id);
    if (n > 0) (void)write_all(c->fd, out, (size_t)n);
    return;
  }

  send_err(c->fd, id, "Unknown RPC method");
}

static void drop_client(HaldClient *c) {
  if (!c || !c->active) return;
  hald_pty_close_for_client(g_ptys, HALD_MAX_PTYS, c->fd, g_epoll_fd);
  epoll_ctl(g_epoll_fd, EPOLL_CTL_DEL, c->fd, NULL);
  close(c->fd);
  c->fd = -1;
  c->rx_len = 0;
  c->active = false;
}

static HaldClient *find_client_by_fd(int fd) {
  for (int i = 0; i < HALD_MAX_CLIENTS; i++) {
    if (g_clients[i].active && g_clients[i].fd == fd) return &g_clients[i];
  }
  return NULL;
}

static void accept_new_client(void) {
  int cfd = accept(g_listen_fd, NULL, NULL);
  if (cfd < 0) return;

  int flags = fcntl(cfd, F_GETFL, 0);
  if (flags >= 0) (void)fcntl(cfd, F_SETFL, flags | O_NONBLOCK);
  (void)fcntl(cfd, F_SETFD, FD_CLOEXEC);

  for (int i = 0; i < HALD_MAX_CLIENTS; i++) {
    if (!g_clients[i].active) {
      g_clients[i].fd = cfd;
      g_clients[i].rx_len = 0;
      g_clients[i].active = true;
      struct epoll_event ev;
      memset(&ev, 0, sizeof(ev));
      ev.events = EPOLLIN | EPOLLHUP | EPOLLERR;
      ev.data.fd = cfd;
      if (epoll_ctl(g_epoll_fd, EPOLL_CTL_ADD, cfd, &ev) != 0) {
        g_clients[i].active = false;
        close(cfd);
      }
      return;
    }
  }
  close(cfd);
}

static void handle_pty_readable(HaldPtySession *s) {
  uint8_t buf[8192];
  for (;;) {
    ssize_t n = read(s->master_fd, buf, sizeof(buf));
    if (n > 0) {
      char b64[16384];
      hald_base64_encode(buf, (size_t)n, b64, sizeof(b64));
      char frame[16600];
      int fn = snprintf(frame, sizeof(frame),
                        "{\"event\":\"pty_data\",\"ptyId\":%d,\"dataB64\":\"%s\"}\n",
                        s->id, b64);
      if (fn > 0 && s->client_fd >= 0) {
        (void)write_all(s->client_fd, frame, (size_t)fn);
      }
    } else if (n == 0 || (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR)) {
      int pty_id = s->id;
      int client_fd = s->client_fd;
      epoll_ctl(g_epoll_fd, EPOLL_CTL_DEL, s->master_fd, NULL);
      hald_pty_close(s);
      if (client_fd >= 0) {
        char frame[128];
        int fn = snprintf(frame, sizeof(frame), "{\"event\":\"pty_exit\",\"ptyId\":%d}\n", pty_id);
        if (fn > 0) (void)write_all(client_fd, frame, (size_t)fn);
      }
      break;
    } else {
      break;
    }
  }
}

static void resolve_default_socket(char *out, size_t cap) {
  const char *xdg = getenv("XDG_RUNTIME_DIR");
  if (xdg && xdg[0]) {
    snprintf(out, cap, "%s/nos-hald.sock", xdg);
  } else {
    snprintf(out, cap, "/tmp/nos-hald-%u.sock", (unsigned int)getuid());
  }
}

int main(int argc, char **argv) {
  resolve_default_socket(g_sock_path, sizeof(g_sock_path));
  for (int i = 1; i < argc; i++) {
    if (strcmp(argv[i], "--socket") == 0 && i + 1 < argc) {
      snprintf(g_sock_path, sizeof(g_sock_path), "%s", argv[++i]);
    }
  }

  signal(SIGPIPE, SIG_IGN);
  signal(SIGINT, on_sig);
  signal(SIGTERM, on_sig);

  hald_pty_init_all(g_ptys, HALD_MAX_PTYS);
  memset(g_clients, 0, sizeof(g_clients));
  hald_sample_cpu(&g_prev_cpu);

  g_listen_fd = socket(AF_UNIX, SOCK_STREAM, 0);
  if (g_listen_fd < 0) {
    perror("socket");
    return 1;
  }

  struct sockaddr_un addr;
  memset(&addr, 0, sizeof(addr));
  addr.sun_family = AF_UNIX;
  if (strlen(g_sock_path) >= sizeof(addr.sun_path)) {
    fprintf(stderr, "Socket path too long: %s\n", g_sock_path);
    close(g_listen_fd);
    return 1;
  }
  snprintf(addr.sun_path, sizeof(addr.sun_path), "%s", g_sock_path);
  unlink(g_sock_path);

  if (bind(g_listen_fd, (struct sockaddr *)&addr, sizeof(addr)) != 0) {
    perror("bind");
    close(g_listen_fd);
    return 1;
  }
  (void)chmod(g_sock_path, 0600);

  if (listen(g_listen_fd, 16) != 0) {
    perror("listen");
    unlink(g_sock_path);
    close(g_listen_fd);
    return 1;
  }

  int lflags = fcntl(g_listen_fd, F_GETFL, 0);
  if (lflags >= 0) (void)fcntl(g_listen_fd, F_SETFL, lflags | O_NONBLOCK);

  g_epoll_fd = epoll_create1(EPOLL_CLOEXEC);
  if (g_epoll_fd < 0) {
    perror("epoll_create1");
    unlink(g_sock_path);
    close(g_listen_fd);
    return 1;
  }

  struct epoll_event lev;
  memset(&lev, 0, sizeof(lev));
  lev.events = EPOLLIN;
  lev.data.fd = g_listen_fd;
  epoll_ctl(g_epoll_fd, EPOLL_CTL_ADD, g_listen_fd, &lev);

  fprintf(stdout, "nos-hald %s listening on %s\n", HALD_VERSION, g_sock_path);
  fflush(stdout);

  struct epoll_event events[32];
  while (g_running) {
    int n = epoll_wait(g_epoll_fd, events, 32, 1000);
    if (n < 0) {
      if (errno == EINTR) continue;
      break;
    }

    for (int i = 0; i < n; i++) {
      int fd = events[i].data.fd;
      if (fd == g_listen_fd) {
        accept_new_client();
        continue;
      }

      HaldPtySession *pty = hald_pty_find_by_fd(g_ptys, HALD_MAX_PTYS, fd);
      if (pty) {
        handle_pty_readable(pty);
        continue;
      }

      HaldClient *c = find_client_by_fd(fd);
      if (!c) continue;

      if (events[i].events & (EPOLLHUP | EPOLLERR)) {
        drop_client(c);
        continue;
      }

      for (;;) {
        size_t avail = sizeof(c->rx_buf) - 1 - c->rx_len;
        if (avail == 0) {
          drop_client(c);
          break;
        }
        ssize_t r = read(c->fd, c->rx_buf + c->rx_len, avail);
        if (r > 0) {
          c->rx_len += (size_t)r;
          c->rx_buf[c->rx_len] = '\0';
          char *start = c->rx_buf;
          char *nl = NULL;
          while ((nl = strchr(start, '\n')) != NULL) {
            *nl = '\0';
            if (*start != '\0') {
              handle_line(c, start);
            }
            start = nl + 1;
          }
          size_t rem = strlen(start);
          memmove(c->rx_buf, start, rem);
          c->rx_len = rem;
        } else if (r == 0) {
          drop_client(c);
          break;
        } else {
          if (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
            drop_client(c);
          }
          break;
        }
      }
    }
    hald_pty_reap_children(g_ptys, HALD_MAX_PTYS, g_epoll_fd);
  }

  for (int i = 0; i < HALD_MAX_CLIENTS; i++) {
    if (g_clients[i].active) drop_client(&g_clients[i]);
  }
  close(g_epoll_fd);
  close(g_listen_fd);
  unlink(g_sock_path);
  return 0;
}
