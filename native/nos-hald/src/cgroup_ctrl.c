#include "hald.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static bool read_line_trimmed(const char *path, char *out, size_t cap) {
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

void hald_cgroup_probe(HaldCgroupStatus *out) {
  if (!out) return;
  memset(out, 0, sizeof(*out));
  struct stat st;
  if (stat("/sys/fs/cgroup/cgroup.controllers", &st) != 0) {
    return;
  }
  out->cgroup_v2_available = true;
  if (!read_line_trimmed("/sys/fs/cgroup/cgroup.controllers", out->controllers, sizeof(out->controllers))) {
    out->controllers[0] = '\0';
  }
  char buf[64];
  if (read_line_trimmed("/sys/fs/cgroup/memory.current", buf, sizeof(buf))) {
    out->memory_current_bytes = strtoull(buf, NULL, 10);
  }
  out->freeze_writable = (access("/sys/fs/cgroup/cgroup.freeze", W_OK) == 0);
  out->memory_reclaim_writable = (access("/sys/fs/cgroup/memory.reclaim", W_OK) == 0);
}

static bool resolve_user_cgroup_dir(const char *app_id, char *dir_out, size_t cap) {
  if (!hald_is_safe_id(app_id)) return false;
  /* Check systemd user slice or nOS scope first, fall back to root cgroup probe */
  snprintf(dir_out, cap, "/sys/fs/cgroup/nos-%s.scope", app_id);
  struct stat st;
  if (stat(dir_out, &st) == 0 && S_ISDIR(st.st_mode)) return true;
  return false;
}

bool hald_cgroup_freeze_app(const char *app_id, bool freeze, char *err_buf, size_t err_cap) {
  char cg_dir[256];
  if (!resolve_user_cgroup_dir(app_id, cg_dir, sizeof(cg_dir))) {
    snprintf(err_buf, err_cap, "No active cgroup v2 scope for app '%s'", app_id ? app_id : "");
    return false;
  }
  char freeze_path[320];
  snprintf(freeze_path, sizeof(freeze_path), "%s/cgroup.freeze", cg_dir);
  FILE *fp = fopen(freeze_path, "w");
  if (!fp) {
    snprintf(err_buf, err_cap, "Cannot open %s: %s", freeze_path, strerror(errno));
    return false;
  }
  fprintf(fp, "%d\n", freeze ? 1 : 0);
  fclose(fp);
  return true;
}

bool hald_cgroup_reclaim(const char *app_id, uint64_t bytes, char *err_buf, size_t err_cap) {
  char cg_dir[256];
  if (!resolve_user_cgroup_dir(app_id, cg_dir, sizeof(cg_dir))) {
    snprintf(err_buf, err_cap, "No active cgroup v2 scope for app '%s'", app_id ? app_id : "");
    return false;
  }
  char reclaim_path[320];
  snprintf(reclaim_path, sizeof(reclaim_path), "%s/memory.reclaim", cg_dir);
  FILE *fp = fopen(reclaim_path, "w");
  if (!fp) {
    snprintf(err_buf, err_cap, "Cannot open %s: %s", reclaim_path, strerror(errno));
    return false;
  }
  fprintf(fp, "%llu\n", (unsigned long long)bytes);
  fclose(fp);
  return true;
}
