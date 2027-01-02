#ifndef NOS_HALD_H
#define NOS_HALD_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>

#define HALD_VERSION "2.1.0-c11"
#define HALD_MAX_CLIENTS 64
#define HALD_MAX_PTYS 16
#define HALD_RX_BUF_SIZE 65536
#define HALD_TX_BUF_SIZE 131072
#define HALD_MAX_PROCS 256

typedef struct {
  uint64_t total_ticks;
  uint64_t idle_ticks;
} HaldCpuSample;

typedef struct {
  double cpu_percent;
  uint64_t ram_total_bytes;
  uint64_t ram_available_bytes;
  uint64_t ram_used_bytes;
  double ram_percent;
  uint64_t swap_total_bytes;
  uint64_t swap_free_bytes;
  double uptime_seconds;
  double load_1m;
  double load_5m;
  double load_15m;
  int cpu_cores;
} HaldSysMetrics;

typedef struct {
  int pid;
  int ppid;
  char state;
  int nice_val;
  uint64_t rss_bytes;
  uint64_t utime_ticks;
  uint64_t stime_ticks;
  uint32_t uid;
  char name[64];
} HaldProcEntry;

typedef struct {
  bool cgroup_v2_available;
  bool freeze_writable;
  bool memory_reclaim_writable;
  uint64_t memory_current_bytes;
  char controllers[256];
} HaldCgroupStatus;

typedef struct {
  bool present;
  int capacity_pct;
  char status[32];
  bool ac_online;
  char supply_name[64];
} HaldBatteryInfo;

typedef struct {
  char name[32];
  char operstate[16];
  bool is_wireless;
  uint64_t rx_bytes;
  uint64_t tx_bytes;
} HaldNetIface;

typedef struct {
  char id[96];
  char name[128];
  char exec_line[256];
  char icon[128];
  char categories[128];
} HaldDesktopApp;

typedef struct {
  int id;
  int master_fd;
  pid_t child_pid;
  int client_fd;
  int cols;
  int rows;
  bool active;
} HaldPtySession;

/* hald_util.c */
void hald_json_escape(const char *src, char *dst, size_t dst_cap);
bool hald_json_get_string(const char *json, const char *key, char *out, size_t out_cap);
bool hald_json_get_int(const char *json, const char *key, int64_t *out);
bool hald_json_get_bool(const char *json, const char *key, bool *out);
size_t hald_base64_encode(const uint8_t *src, size_t len, char *dst, size_t dst_cap);
int hald_base64_decode(const char *src, uint8_t *dst, size_t dst_cap);
bool hald_is_safe_id(const char *s);
bool hald_is_safe_rel_path(const char *s);

/* proc_metrics.c */
bool hald_sample_cpu(HaldCpuSample *out);
double hald_compute_cpu_pct(const HaldCpuSample *prev, const HaldCpuSample *curr);
bool hald_read_sys_metrics(HaldCpuSample *prev_cpu, HaldSysMetrics *out);
int hald_list_processes(HaldProcEntry *out, int max_count);
bool hald_signal_process(int pid, const char *sig_name, char *err_buf, size_t err_cap);
bool hald_renice_process(int pid, int nice_val, char *err_buf, size_t err_cap);

/* cgroup_ctrl.c */
void hald_cgroup_probe(HaldCgroupStatus *out);
bool hald_cgroup_freeze_app(const char *app_id, bool freeze, char *err_buf, size_t err_cap);
bool hald_cgroup_reclaim(const char *app_id, uint64_t bytes, char *err_buf, size_t err_cap);

/* pty_mgr.c */
void hald_pty_init_all(HaldPtySession *sessions, int max_sessions);
int hald_pty_spawn(HaldPtySession *sessions, int max_sessions, int client_fd,
                   const char *cwd, int cols, int rows, char *err_buf, size_t err_cap);
HaldPtySession *hald_pty_find_by_id(HaldPtySession *sessions, int max_sessions, int pty_id);
HaldPtySession *hald_pty_find_by_fd(HaldPtySession *sessions, int max_sessions, int master_fd);
bool hald_pty_write(HaldPtySession *s, const uint8_t *data, size_t len);
bool hald_pty_resize(HaldPtySession *s, int cols, int rows);
void hald_pty_close(HaldPtySession *s);
void hald_pty_close_for_client(HaldPtySession *sessions, int max_sessions, int client_fd, int epoll_fd);
void hald_pty_reap_children(HaldPtySession *sessions, int max_sessions, int epoll_fd);

/* sys_hal.c */
void hald_read_battery(HaldBatteryInfo *out);
int hald_list_net_ifaces(HaldNetIface *out, int max_ifaces);
int hald_scan_desktop_apps(HaldDesktopApp *out, int max_apps);
bool hald_launch_desktop_app(const char *desktop_id, pid_t *out_pid, char *err_buf, size_t err_cap);
bool hald_power_action(const char *action, char *err_buf, size_t err_cap);
bool hald_audio_get(int *out_vol_pct, bool *out_muted);
bool hald_audio_set(int vol_pct, int mute_toggle_or_set, char *err_buf, size_t err_cap);
bool hald_wayland_status(char *display_buf, size_t display_cap, bool *out_labwc);

#endif /* NOS_HALD_H */
