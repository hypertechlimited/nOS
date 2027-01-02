#include "hald.h"

#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <unistd.h>

bool hald_sample_cpu(HaldCpuSample *out) {
  if (!out) return false;
  FILE *fp = fopen("/proc/stat", "r");
  if (!fp) return false;

  char line[512];
  bool ok = false;
  if (fgets(line, sizeof(line), fp)) {
    unsigned long long user = 0, nice = 0, sys = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0;
    int n = sscanf(line, "cpu %llu %llu %llu %llu %llu %llu %llu %llu",
                   &user, &nice, &sys, &idle, &iowait, &irq, &softirq, &steal);
    if (n >= 4) {
      out->idle_ticks = (uint64_t)(idle + iowait);
      out->total_ticks = (uint64_t)(user + nice + sys + idle + iowait + irq + softirq + steal);
      ok = true;
    }
  }
  fclose(fp);
  return ok;
}

double hald_compute_cpu_pct(const HaldCpuSample *prev, const HaldCpuSample *curr) {
  if (!prev || !curr) return 0.0;
  if (curr->total_ticks <= prev->total_ticks) return 0.0;
  uint64_t total_delta = curr->total_ticks - prev->total_ticks;
  uint64_t idle_delta = (curr->idle_ticks >= prev->idle_ticks) ? (curr->idle_ticks - prev->idle_ticks) : 0;
  if (total_delta == 0) return 0.0;
  double busy = 1.0 - ((double)idle_delta / (double)total_delta);
  if (busy < 0.0) busy = 0.0;
  if (busy > 1.0) busy = 1.0;
  return (double)((int)(busy * 1000.0 + 0.5)) / 10.0;
}

bool hald_read_sys_metrics(HaldCpuSample *prev_cpu, HaldSysMetrics *out) {
  if (!out) return false;
  memset(out, 0, sizeof(*out));

  HaldCpuSample now_cpu = {0, 0};
  if (hald_sample_cpu(&now_cpu)) {
    if (prev_cpu && prev_cpu->total_ticks > 0) {
      out->cpu_percent = hald_compute_cpu_pct(prev_cpu, &now_cpu);
    }
    if (prev_cpu) *prev_cpu = now_cpu;
  }

  long cores = sysconf(_SC_NPROCESSORS_ONLN);
  out->cpu_cores = (cores > 0) ? (int)cores : 1;

  FILE *mem = fopen("/proc/meminfo", "r");
  if (mem) {
    char key[64];
    unsigned long long kb = 0;
    char unit[16];
    uint64_t mem_free = 0;
    bool has_avail = false;
    while (fscanf(mem, "%63s %llu %15s", key, &kb, unit) >= 2) {
      if (strcmp(key, "MemTotal:") == 0) out->ram_total_bytes = kb * 1024ULL;
      else if (strcmp(key, "MemAvailable:") == 0) {
        out->ram_available_bytes = kb * 1024ULL;
        has_avail = true;
      } else if (strcmp(key, "MemFree:") == 0) {
        mem_free = kb * 1024ULL;
      } else if (strcmp(key, "SwapTotal:") == 0) {
        out->swap_total_bytes = kb * 1024ULL;
      } else if (strcmp(key, "SwapFree:") == 0) {
        out->swap_free_bytes = kb * 1024ULL;
      }
      int ch;
      while ((ch = fgetc(mem)) != '\n' && ch != EOF) {}
    }
    fclose(mem);
    if (!has_avail) out->ram_available_bytes = mem_free;
    if (out->ram_total_bytes >= out->ram_available_bytes) {
      out->ram_used_bytes = out->ram_total_bytes - out->ram_available_bytes;
    }
    if (out->ram_total_bytes > 0) {
      double pct = ((double)out->ram_used_bytes / (double)out->ram_total_bytes) * 100.0;
      out->ram_percent = (double)((int)(pct * 10.0 + 0.5)) / 10.0;
    }
  }

  FILE *up = fopen("/proc/uptime", "r");
  if (up) {
    double up_sec = 0.0;
    if (fscanf(up, "%lf", &up_sec) == 1) out->uptime_seconds = up_sec;
    fclose(up);
  }

  FILE *la = fopen("/proc/loadavg", "r");
  if (la) {
    if (fscanf(la, "%lf %lf %lf", &out->load_1m, &out->load_5m, &out->load_15m) != 3) {
      out->load_1m = out->load_5m = out->load_15m = 0.0;
    }
    fclose(la);
  }

  return true;
}

static bool is_digits_only(const char *s) {
  if (!s || !s[0]) return false;
  for (size_t i = 0; s[i]; i++) {
    if (!isdigit((unsigned char)s[i])) return false;
  }
  return true;
}

static bool read_proc_entry(int pid, long page_size, HaldProcEntry *entry) {
  char path[64];
  snprintf(path, sizeof(path), "/proc/%d/stat", pid);
  FILE *fp = fopen(path, "r");
  if (!fp) return false;

  char buf[1024];
  size_t n = fread(buf, 1, sizeof(buf) - 1, fp);
  fclose(fp);
  if (n == 0) return false;
  buf[n] = '\0';

  char *lparen = strchr(buf, '(');
  char *rparen = strrchr(buf, ')');
  if (!lparen || !rparen || rparen <= lparen) return false;

  memset(entry, 0, sizeof(*entry));
  entry->pid = pid;
  size_t name_len = (size_t)(rparen - lparen - 1);
  if (name_len >= sizeof(entry->name)) name_len = sizeof(entry->name) - 1;
  memcpy(entry->name, lparen + 1, name_len);
  entry->name[name_len] = '\0';

  char state = 'S';
  int ppid = 0;
  unsigned long long utime = 0, stime = 0;
  long nice_val = 0;
  long rss_pages = 0;

  /* Fields after ") ": 3=state 4=ppid ... 14=utime 15=stime ... 19=nice ... 24=rss */
  const char *p = rparen + 2;
  int field = 3;
  while (*p && field <= 24) {
    while (*p == ' ') p++;
    if (!*p) break;
    if (field == 3) state = *p;
    else if (field == 4) ppid = (int)strtol(p, NULL, 10);
    else if (field == 14) utime = strtoull(p, NULL, 10);
    else if (field == 15) stime = strtoull(p, NULL, 10);
    else if (field == 19) nice_val = strtol(p, NULL, 10);
    else if (field == 24) rss_pages = strtol(p, NULL, 10);

    while (*p && *p != ' ') p++;
    field++;
  }

  entry->ppid = ppid;
  entry->state = state;
  entry->nice_val = (int)nice_val;
  entry->utime_ticks = (uint64_t)utime;
  entry->stime_ticks = (uint64_t)stime;
  entry->rss_bytes = (rss_pages > 0) ? (uint64_t)rss_pages * (uint64_t)page_size : 0;

  snprintf(path, sizeof(path), "/proc/%d/status", pid);
  FILE *st = fopen(path, "r");
  if (st) {
    char line[256];
    while (fgets(line, sizeof(line), st)) {
      unsigned int uid = 0;
      if (sscanf(line, "Uid: %u", &uid) == 1) {
        entry->uid = uid;
        break;
      }
    }
    fclose(st);
  }

  return true;
}

static int cmp_proc_rss_desc(const void *a, const void *b) {
  const HaldProcEntry *pa = (const HaldProcEntry *)a;
  const HaldProcEntry *pb = (const HaldProcEntry *)b;
  if (pb->rss_bytes > pa->rss_bytes) return 1;
  if (pb->rss_bytes < pa->rss_bytes) return -1;
  return (pa->pid > pb->pid) - (pa->pid < pb->pid);
}

int hald_list_processes(HaldProcEntry *out, int max_count) {
  if (!out || max_count <= 0) return 0;
  DIR *d = opendir("/proc");
  if (!d) return 0;

  long page_size = sysconf(_SC_PAGESIZE);
  if (page_size <= 0) page_size = 4096;

  int cap = max_count < HALD_MAX_PROCS ? HALD_MAX_PROCS : max_count;
  HaldProcEntry *buf = calloc((size_t)cap, sizeof(HaldProcEntry));
  if (!buf) {
    closedir(d);
    return 0;
  }

  int count = 0;
  struct dirent *ent;
  while ((ent = readdir(d)) != NULL && count < cap) {
    if (!is_digits_only(ent->d_name)) continue;
    int pid = atoi(ent->d_name);
    if (pid <= 0) continue;
    if (read_proc_entry(pid, page_size, &buf[count])) {
      count++;
    }
  }
  closedir(d);

  qsort(buf, (size_t)count, sizeof(HaldProcEntry), cmp_proc_rss_desc);
  int ret = count < max_count ? count : max_count;
  memcpy(out, buf, (size_t)ret * sizeof(HaldProcEntry));
  free(buf);
  return ret;
}

bool hald_signal_process(int pid, const char *sig_name, char *err_buf, size_t err_cap) {
  if (pid <= 1) {
    snprintf(err_buf, err_cap, "Refusing to signal protected PID %d", pid);
    return false;
  }
  if (!sig_name) {
    snprintf(err_buf, err_cap, "Missing signal name");
    return false;
  }
  int sig = 0;
  if (strcmp(sig_name, "SIGTERM") == 0) sig = SIGTERM;
  else if (strcmp(sig_name, "SIGINT") == 0) sig = SIGINT;
  else if (strcmp(sig_name, "SIGSTOP") == 0) sig = SIGSTOP;
  else if (strcmp(sig_name, "SIGCONT") == 0) sig = SIGCONT;
  else if (strcmp(sig_name, "SIGKILL") == 0) sig = SIGKILL;
  else {
    snprintf(err_buf, err_cap, "Unsupported signal: %s", sig_name);
    return false;
  }

  if (kill((pid_t)pid, sig) != 0) {
    snprintf(err_buf, err_cap, "kill(%d, %s) failed: %s", pid, sig_name, strerror(errno));
    return false;
  }
  return true;
}

bool hald_renice_process(int pid, int nice_val, char *err_buf, size_t err_cap) {
  if (pid <= 1) {
    snprintf(err_buf, err_cap, "Refusing to renice protected PID %d", pid);
    return false;
  }
  if (nice_val < -20) nice_val = -20;
  if (nice_val > 19) nice_val = 19;
  errno = 0;
  if (setpriority(PRIO_PROCESS, (id_t)pid, nice_val) != 0) {
    snprintf(err_buf, err_cap, "setpriority(%d, %d) failed: %s", pid, nice_val, strerror(errno));
    return false;
  }
  return true;
}
