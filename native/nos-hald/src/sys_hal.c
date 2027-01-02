#include "hald.h"

#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static void copy_str(char *dst, size_t cap, const char *src) {
  if (!dst || cap == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }
  size_t len = strlen(src);
  if (len >= cap) len = cap - 1;
  memcpy(dst, src, len);
  dst[len] = '\0';
}

static bool read_sysfs_str(const char *path, char *out, size_t cap) {
  FILE *fp = fopen(path, "r");
  if (!fp) return false;
  if (!fgets(out, (int)cap, fp)) {
    fclose(fp);
    return false;
  }
  fclose(fp);
  size_t len = strlen(out);
  while (len > 0 && (out[len - 1] == '\n' || out[len - 1] == '\r')) {
    out[--len] = '\0';
  }
  return true;
}

void hald_read_battery(HaldBatteryInfo *out) {
  if (!out) return;
  memset(out, 0, sizeof(*out));
  out->capacity_pct = -1;
  copy_str(out->status, sizeof(out->status), "Unknown");

  DIR *d = opendir("/sys/class/power_supply");
  if (!d) return;

  struct dirent *ent;
  while ((ent = readdir(d)) != NULL) {
    if (ent->d_name[0] == '.') continue;
    char type_path[320];
    char type_buf[32];
    snprintf(type_path, sizeof(type_path), "/sys/class/power_supply/%s/type", ent->d_name);
    if (!read_sysfs_str(type_path, type_buf, sizeof(type_buf))) continue;

    if (strcmp(type_buf, "Mains") == 0) {
      char on_path[320];
      char on_buf[16];
      snprintf(on_path, sizeof(on_path), "/sys/class/power_supply/%s/online", ent->d_name);
      if (read_sysfs_str(on_path, on_buf, sizeof(on_buf)) && atoi(on_buf) == 1) {
        out->ac_online = true;
      }
    } else if (strcmp(type_buf, "Battery") == 0 && !out->present) {
      char cap_path[320];
      char cap_buf[16];
      char st_path[320];
      out->present = true;
      copy_str(out->supply_name, sizeof(out->supply_name), ent->d_name);
      snprintf(cap_path, sizeof(cap_path), "/sys/class/power_supply/%s/capacity", ent->d_name);
      if (read_sysfs_str(cap_path, cap_buf, sizeof(cap_buf))) {
        out->capacity_pct = atoi(cap_buf);
      }
      snprintf(st_path, sizeof(st_path), "/sys/class/power_supply/%s/status", ent->d_name);
      (void)read_sysfs_str(st_path, out->status, sizeof(out->status));
    }
  }
  closedir(d);
}

int hald_list_net_ifaces(HaldNetIface *out, int max_ifaces) {
  if (!out || max_ifaces <= 0) return 0;
  DIR *d = opendir("/sys/class/net");
  if (!d) return 0;

  int count = 0;
  struct dirent *ent;
  while ((ent = readdir(d)) != NULL && count < max_ifaces) {
    if (ent->d_name[0] == '.') continue;
    HaldNetIface *iface = &out[count];
    memset(iface, 0, sizeof(*iface));
    copy_str(iface->name, sizeof(iface->name), ent->d_name);

    char path[320];
    char buf[64];
    snprintf(path, sizeof(path), "/sys/class/net/%s/operstate", ent->d_name);
    if (!read_sysfs_str(path, iface->operstate, sizeof(iface->operstate))) {
      copy_str(iface->operstate, sizeof(iface->operstate), "unknown");
    }

    snprintf(path, sizeof(path), "/sys/class/net/%s/wireless", ent->d_name);
    struct stat st;
    iface->is_wireless = (stat(path, &st) == 0);

    snprintf(path, sizeof(path), "/sys/class/net/%s/statistics/rx_bytes", ent->d_name);
    if (read_sysfs_str(path, buf, sizeof(buf))) iface->rx_bytes = strtoull(buf, NULL, 10);
    snprintf(path, sizeof(path), "/sys/class/net/%s/statistics/tx_bytes", ent->d_name);
    if (read_sysfs_str(path, buf, sizeof(buf))) iface->tx_bytes = strtoull(buf, NULL, 10);

    count++;
  }
  closedir(d);
  return count;
}

static bool parse_desktop_file(const char *full_path, const char *id, HaldDesktopApp *app) {
  FILE *fp = fopen(full_path, "r");
  if (!fp) return false;

  memset(app, 0, sizeof(*app));
  copy_str(app->id, sizeof(app->id), id);

  char line[512];
  bool in_desktop_entry = false;
  bool no_display = false;
  while (fgets(line, sizeof(line), fp)) {
    size_t len = strlen(line);
    while (len > 0 && (line[len - 1] == '\n' || line[len - 1] == '\r')) line[--len] = '\0';
    if (line[0] == '[' && strcmp(line, "[Desktop Entry]") == 0) {
      in_desktop_entry = true;
      continue;
    } else if (line[0] == '[') {
      in_desktop_entry = false;
      continue;
    }
    if (!in_desktop_entry) continue;

    if (strncmp(line, "NoDisplay=true", 14) == 0 || strncmp(line, "Hidden=true", 11) == 0) {
      no_display = true;
    } else if (strncmp(line, "Name=", 5) == 0 && !app->name[0]) {
      copy_str(app->name, sizeof(app->name), line + 5);
    } else if (strncmp(line, "Exec=", 5) == 0 && !app->exec_line[0]) {
      copy_str(app->exec_line, sizeof(app->exec_line), line + 5);
    } else if (strncmp(line, "Icon=", 5) == 0 && !app->icon[0]) {
      copy_str(app->icon, sizeof(app->icon), line + 5);
    } else if (strncmp(line, "Categories=", 11) == 0 && !app->categories[0]) {
      copy_str(app->categories, sizeof(app->categories), line + 11);
    }
  }
  fclose(fp);
  return !no_display && app->name[0] != '\0' && app->exec_line[0] != '\0';
}

static void scan_desktop_dir(const char *dir_path, HaldDesktopApp *out, int *count, int max_apps) {
  DIR *d = opendir(dir_path);
  if (!d) return;
  struct dirent *ent;
  while ((ent = readdir(d)) != NULL && *count < max_apps) {
    size_t len = strlen(ent->d_name);
    if (len < 9 || strcmp(ent->d_name + len - 8, ".desktop") != 0) continue;
    char id[96];
    size_t id_len = len - 8;
    if (id_len >= sizeof(id)) continue;
    memcpy(id, ent->d_name, id_len);
    id[id_len] = '\0';
    if (!hald_is_safe_id(id)) continue;

    char full[512];
    snprintf(full, sizeof(full), "%s/%s", dir_path, ent->d_name);
    if (parse_desktop_file(full, id, &out[*count])) {
      (*count)++;
    }
  }
  closedir(d);
}

int hald_scan_desktop_apps(HaldDesktopApp *out, int max_apps) {
  if (!out || max_apps <= 0) return 0;
  int count = 0;
  const char *home = getenv("HOME");
  if (home && home[0]) {
    char user_dir[384];
    snprintf(user_dir, sizeof(user_dir), "%s/.local/share/applications", home);
    scan_desktop_dir(user_dir, out, &count, max_apps);
  }
  scan_desktop_dir("/usr/share/applications", out, &count, max_apps);
  return count;
}

static bool find_desktop_exec_by_id(const char *desktop_id, char *exec_out, size_t exec_cap) {
  if (!hald_is_safe_id(desktop_id)) return false;
  char path[512];
  HaldDesktopApp app;
  const char *home = getenv("HOME");
  if (home && home[0]) {
    snprintf(path, sizeof(path), "%s/.local/share/applications/%s.desktop", home, desktop_id);
    if (parse_desktop_file(path, desktop_id, &app)) {
      snprintf(exec_out, exec_cap, "%s", app.exec_line);
      return true;
    }
  }
  snprintf(path, sizeof(path), "/usr/share/applications/%s.desktop", desktop_id);
  if (parse_desktop_file(path, desktop_id, &app)) {
    snprintf(exec_out, exec_cap, "%s", app.exec_line);
    return true;
  }
  return false;
}

bool hald_launch_desktop_app(const char *desktop_id, pid_t *out_pid, char *err_buf, size_t err_cap) {
  char exec_line[256];
  if (!find_desktop_exec_by_id(desktop_id, exec_line, sizeof(exec_line))) {
    snprintf(err_buf, err_cap, "Desktop entry '%s' not found", desktop_id ? desktop_id : "");
    return false;
  }

  /* Parse Exec tokens safely without invoking /bin/sh, stripping %f/%F/%u/%U placeholders */
  char *argv[24];
  int argc = 0;
  char copy[256];
  snprintf(copy, sizeof(copy), "%s", exec_line);
  char *saveptr = NULL;
  char *tok = strtok_r(copy, " \t", &saveptr);
  while (tok && argc < 23) {
    if (tok[0] == '%' && tok[1] != '\0' && tok[2] == '\0') {
      tok = strtok_r(NULL, " \t", &saveptr);
      continue;
    }
    argv[argc++] = tok;
    tok = strtok_r(NULL, " \t", &saveptr);
  }
  argv[argc] = NULL;
  if (argc == 0) {
    snprintf(err_buf, err_cap, "Empty Exec command in '%s'", desktop_id);
    return false;
  }

  pid_t pid = fork();
  if (pid < 0) {
    snprintf(err_buf, err_cap, "fork failed: %s", strerror(errno));
    return false;
  }
  if (pid == 0) {
    setsid();
    execvp(argv[0], argv);
    _exit(127);
  }
  if (out_pid) *out_pid = pid;
  return true;
}

bool hald_power_action(const char *action, char *err_buf, size_t err_cap) {
  if (!action) {
    snprintf(err_buf, err_cap, "Missing power action");
    return false;
  }
  const char *sys_verb = NULL;
  if (strcmp(action, "suspend") == 0) sys_verb = "suspend";
  else if (strcmp(action, "reboot") == 0) sys_verb = "reboot";
  else if (strcmp(action, "shutdown") == 0) sys_verb = "poweroff";
  else {
    snprintf(err_buf, err_cap, "Unsupported power action: %s", action);
    return false;
  }

  if (access("/run/systemd/system", F_OK) != 0) {
    snprintf(err_buf, err_cap, "systemd-logind inactive in this container/host");
    return false;
  }

  pid_t pid = fork();
  if (pid < 0) {
    snprintf(err_buf, err_cap, "fork failed: %s", strerror(errno));
    return false;
  }
  if (pid == 0) {
    char *const argv[] = {"systemctl", (char *)sys_verb, "--no-ask-password", NULL};
    execvp("systemctl", argv);
    _exit(127);
  }
  int status = 0;
  if (waitpid(pid, &status, 0) < 0 || !WIFEXITED(status) || WEXITSTATUS(status) != 0) {
    snprintf(err_buf, err_cap, "logind/systemctl rejected '%s' (policy or privilege required)", action);
    return false;
  }
  return true;
}

bool hald_audio_get(int *out_vol_pct, bool *out_muted) {
  if (!out_vol_pct || !out_muted) return false;
  *out_vol_pct = 0;
  *out_muted = false;
  FILE *fp = popen("wpctl get-volume @DEFAULT_AUDIO_SINK@ 2>/dev/null", "r");
  if (!fp) return false;
  char line[128];
  bool ok = false;
  if (fgets(line, sizeof(line), fp)) {
    double vol = 0.0;
    if (sscanf(line, "Volume: %lf", &vol) == 1) {
      *out_vol_pct = (int)(vol * 100.0 + 0.5);
      *out_muted = (strstr(line, "[MUTED]") != NULL);
      ok = true;
    }
  }
  pclose(fp);
  return ok;
}

bool hald_audio_set(int vol_pct, int mute_toggle_or_set, char *err_buf, size_t err_cap) {
  if (access("/usr/bin/wpctl", X_OK) != 0 && access("/bin/wpctl", X_OK) != 0) {
    snprintf(err_buf, err_cap, "PipeWire wpctl not installed on this host");
    return false;
  }
  if (vol_pct >= 0) {
    if (vol_pct > 150) vol_pct = 150;
    char arg[24];
    snprintf(arg, sizeof(arg), "%.2f", (double)vol_pct / 100.0);
    pid_t p = fork();
    if (p == 0) {
      char *const argv[] = {"wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", arg, NULL};
      execvp("wpctl", argv);
      _exit(127);
    }
    int st = 0;
    if (p < 0 || waitpid(p, &st, 0) < 0 || !WIFEXITED(st) || WEXITSTATUS(st) != 0) {
      snprintf(err_buf, err_cap, "Failed to set PipeWire volume");
      return false;
    }
  }
  if (mute_toggle_or_set >= 0) {
    const char *m_arg = mute_toggle_or_set ? "1" : "0";
    pid_t p = fork();
    if (p == 0) {
      char *const argv[] = {"wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", (char *)m_arg, NULL};
      execvp("wpctl", argv);
      _exit(127);
    }
    int st = 0;
    if (p >= 0) waitpid(p, &st, 0);
  }
  return true;
}

bool hald_wayland_status(char *display_buf, size_t display_cap, bool *out_labwc) {
  const char *wl = getenv("WAYLAND_DISPLAY");
  const char *xdg = getenv("XDG_RUNTIME_DIR");
  if (display_buf && display_cap > 0) {
    snprintf(display_buf, display_cap, "%s", wl ? wl : "");
  }
  bool labwc_active = false;
  if (xdg && getenv("LABWC_PID")) {
    labwc_active = true;
  }
  if (out_labwc) *out_labwc = labwc_active;
  return (wl != NULL && wl[0] != '\0');
}
