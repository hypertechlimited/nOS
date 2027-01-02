#include "hald.h"

#include <errno.h>
#include <fcntl.h>
#include <pty.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static int g_next_pty_id = 1;

void hald_pty_init_all(HaldPtySession *sessions, int max_sessions) {
  if (!sessions) return;
  for (int i = 0; i < max_sessions; i++) {
    memset(&sessions[i], 0, sizeof(sessions[i]));
    sessions[i].master_fd = -1;
    sessions[i].child_pid = -1;
    sessions[i].client_fd = -1;
  }
}

static const char *resolve_shell_path(void) {
  const char *env_shell = getenv("SHELL");
  if (env_shell && access(env_shell, X_OK) == 0) {
    return env_shell;
  }
  if (access("/bin/bash", X_OK) == 0) return "/bin/bash";
  return "/bin/sh";
}

int hald_pty_spawn(HaldPtySession *sessions, int max_sessions, int client_fd,
                   const char *cwd, int cols, int rows, char *err_buf, size_t err_cap) {
  int slot = -1;
  for (int i = 0; i < max_sessions; i++) {
    if (!sessions[i].active) {
      slot = i;
      break;
    }
  }
  if (slot < 0) {
    snprintf(err_buf, err_cap, "Maximum concurrent PTY sessions (%d) reached", max_sessions);
    return -1;
  }

  if (cols < 20) cols = 80;
  if (cols > 320) cols = 320;
  if (rows < 5) rows = 24;
  if (rows > 120) rows = 120;

  struct winsize ws;
  memset(&ws, 0, sizeof(ws));
  ws.ws_col = (unsigned short)cols;
  ws.ws_row = (unsigned short)rows;

  int master_fd = -1;
  int slave_fd = -1;
  if (openpty(&master_fd, &slave_fd, NULL, NULL, &ws) != 0) {
    snprintf(err_buf, err_cap, "openpty failed: %s", strerror(errno));
    return -1;
  }

  pid_t pid = fork();
  if (pid < 0) {
    snprintf(err_buf, err_cap, "fork failed: %s", strerror(errno));
    close(master_fd);
    close(slave_fd);
    return -1;
  }

  if (pid == 0) {
    close(master_fd);
    if (setsid() < 0) _exit(126);
    if (ioctl(slave_fd, TIOCSCTTY, 0) < 0) _exit(126);

    dup2(slave_fd, STDIN_FILENO);
    dup2(slave_fd, STDOUT_FILENO);
    dup2(slave_fd, STDERR_FILENO);
    if (slave_fd > STDERR_FILENO) close(slave_fd);

    if (cwd && cwd[0]) {
      struct stat st;
      if (stat(cwd, &st) == 0 && S_ISDIR(st.st_mode)) {
        if (chdir(cwd) != 0) {
          /* ignore chdir failure and continue in inherited cwd */
        }
      }
    }

    setenv("TERM", "xterm-256color", 1);
    setenv("COLORTERM", "truecolor", 1);
    setenv("LANG", "C.UTF-8", 1);
    setenv("NOS_NATIVE_PTY", "1", 1);

    const char *shell = resolve_shell_path();
    char *const argv[] = {(char *)shell, NULL};
    execvp(shell, argv);
    _exit(127);
  }

  close(slave_fd);
  int flags = fcntl(master_fd, F_GETFL, 0);
  if (flags >= 0) {
    (void)fcntl(master_fd, F_SETFL, flags | O_NONBLOCK);
  }
  (void)fcntl(master_fd, F_SETFD, FD_CLOEXEC);

  HaldPtySession *s = &sessions[slot];
  s->id = g_next_pty_id++;
  s->master_fd = master_fd;
  s->child_pid = pid;
  s->client_fd = client_fd;
  s->cols = cols;
  s->rows = rows;
  s->active = true;
  return s->id;
}

HaldPtySession *hald_pty_find_by_id(HaldPtySession *sessions, int max_sessions, int pty_id) {
  for (int i = 0; i < max_sessions; i++) {
    if (sessions[i].active && sessions[i].id == pty_id) return &sessions[i];
  }
  return NULL;
}

HaldPtySession *hald_pty_find_by_fd(HaldPtySession *sessions, int max_sessions, int master_fd) {
  for (int i = 0; i < max_sessions; i++) {
    if (sessions[i].active && sessions[i].master_fd == master_fd) return &sessions[i];
  }
  return NULL;
}

bool hald_pty_write(HaldPtySession *s, const uint8_t *data, size_t len) {
  if (!s || !s->active || s->master_fd < 0 || !data || len == 0) return false;
  size_t off = 0;
  while (off < len) {
    ssize_t n = write(s->master_fd, data + off, len - off);
    if (n < 0) {
      if (errno == EINTR) continue;
      if (errno == EAGAIN || errno == EWOULDBLOCK) break;
      return false;
    }
    off += (size_t)n;
  }
  return true;
}

bool hald_pty_resize(HaldPtySession *s, int cols, int rows) {
  if (!s || !s->active || s->master_fd < 0) return false;
  if (cols < 20) cols = 20;
  if (cols > 320) cols = 320;
  if (rows < 5) rows = 5;
  if (rows > 120) rows = 120;
  struct winsize ws;
  memset(&ws, 0, sizeof(ws));
  ws.ws_col = (unsigned short)cols;
  ws.ws_row = (unsigned short)rows;
  if (ioctl(s->master_fd, TIOCSWINSZ, &ws) != 0) return false;
  s->cols = cols;
  s->rows = rows;
  return true;
}

void hald_pty_close(HaldPtySession *s) {
  if (!s || !s->active) return;
  if (s->master_fd >= 0) {
    close(s->master_fd);
    s->master_fd = -1;
  }
  if (s->child_pid > 1) {
    kill(-s->child_pid, SIGHUP);
    kill(s->child_pid, SIGTERM);
    (void)waitpid(s->child_pid, NULL, WNOHANG);
    s->child_pid = -1;
  }
  s->client_fd = -1;
  s->active = false;
}

void hald_pty_close_for_client(HaldPtySession *sessions, int max_sessions, int client_fd, int epoll_fd) {
  for (int i = 0; i < max_sessions; i++) {
    if (sessions[i].active && sessions[i].client_fd == client_fd) {
      if (epoll_fd >= 0 && sessions[i].master_fd >= 0) {
        epoll_ctl(epoll_fd, EPOLL_CTL_DEL, sessions[i].master_fd, NULL);
      }
      hald_pty_close(&sessions[i]);
    }
  }
}

void hald_pty_reap_children(HaldPtySession *sessions, int max_sessions, int epoll_fd) {
  int status = 0;
  pid_t dead;
  while ((dead = waitpid(-1, &status, WNOHANG)) > 0) {
    for (int i = 0; i < max_sessions; i++) {
      if (sessions[i].active && sessions[i].child_pid == dead) {
        if (epoll_fd >= 0 && sessions[i].master_fd >= 0) {
          epoll_ctl(epoll_fd, EPOLL_CTL_DEL, sessions[i].master_fd, NULL);
        }
        if (sessions[i].master_fd >= 0) {
          close(sessions[i].master_fd);
          sessions[i].master_fd = -1;
        }
        sessions[i].child_pid = -1;
        sessions[i].active = false;
      }
    }
  }
}
