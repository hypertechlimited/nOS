#include "hald.h"

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

void hald_json_escape(const char *src, char *dst, size_t dst_cap) {
  if (!dst || dst_cap == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }
  size_t w = 0;
  for (size_t i = 0; src[i] != '\0' && w + 7 < dst_cap; i++) {
    unsigned char c = (unsigned char)src[i];
    if (c == '"') {
      dst[w++] = '\\';
      dst[w++] = '"';
    } else if (c == '\\') {
      dst[w++] = '\\';
      dst[w++] = '\\';
    } else if (c == '\b') {
      dst[w++] = '\\';
      dst[w++] = 'b';
    } else if (c == '\f') {
      dst[w++] = '\\';
      dst[w++] = 'f';
    } else if (c == '\n') {
      dst[w++] = '\\';
      dst[w++] = 'n';
    } else if (c == '\r') {
      dst[w++] = '\\';
      dst[w++] = 'r';
    } else if (c == '\t') {
      dst[w++] = '\\';
      dst[w++] = 't';
    } else if (c < 0x20) {
      int n = snprintf(dst + w, dst_cap - w, "\\u%04x", (unsigned int)c);
      if (n > 0) w += (size_t)n;
    } else {
      dst[w++] = (char)c;
    }
  }
  dst[w] = '\0';
}

static const char *find_json_key_value(const char *json, const char *key) {
  if (!json || !key || !key[0]) return NULL;
  size_t key_len = strlen(key);
  const char *p = json;
  bool in_str = false;
  while (*p) {
    if (*p == '"' && (p == json || *(p - 1) != '\\')) {
      if (!in_str) {
        const char *start = p + 1;
        if (strncmp(start, key, key_len) == 0 && start[key_len] == '"') {
          const char *after = start + key_len + 1;
          while (*after && isspace((unsigned char)*after)) after++;
          if (*after == ':') {
            after++;
            while (*after && isspace((unsigned char)*after)) after++;
            return after;
          }
        }
        in_str = true;
      } else {
        in_str = false;
      }
    }
    p++;
  }
  return NULL;
}

bool hald_json_get_string(const char *json, const char *key, char *out, size_t out_cap) {
  if (!out || out_cap == 0) return false;
  out[0] = '\0';
  const char *val = find_json_key_value(json, key);
  if (!val || *val != '"') return false;
  val++;
  size_t w = 0;
  while (*val && *val != '"' && w + 1 < out_cap) {
    if (*val == '\\' && *(val + 1) != '\0') {
      val++;
      switch (*val) {
        case 'n': out[w++] = '\n'; break;
        case 'r': out[w++] = '\r'; break;
        case 't': out[w++] = '\t'; break;
        case '"': out[w++] = '"'; break;
        case '\\': out[w++] = '\\'; break;
        case '/': out[w++] = '/'; break;
        default: out[w++] = *val; break;
      }
      val++;
    } else {
      out[w++] = *val++;
    }
  }
  out[w] = '\0';
  return true;
}

bool hald_json_get_int(const char *json, const char *key, int64_t *out) {
  if (!out) return false;
  const char *val = find_json_key_value(json, key);
  if (!val) return false;
  if (*val != '-' && !isdigit((unsigned char)*val)) return false;
  char *end = NULL;
  long long parsed = strtoll(val, &end, 10);
  if (end == val) return false;
  *out = (int64_t)parsed;
  return true;
}

bool hald_json_get_bool(const char *json, const char *key, bool *out) {
  if (!out) return false;
  const char *val = find_json_key_value(json, key);
  if (!val) return false;
  if (strncmp(val, "true", 4) == 0) {
    *out = true;
    return true;
  }
  if (strncmp(val, "false", 5) == 0) {
    *out = false;
    return true;
  }
  return false;
}

static const char B64_TABLE[] =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

size_t hald_base64_encode(const uint8_t *src, size_t len, char *dst, size_t dst_cap) {
  if (!dst || dst_cap == 0) return 0;
  size_t w = 0;
  for (size_t i = 0; i < len && w + 5 <= dst_cap; i += 3) {
    uint32_t b0 = src[i];
    uint32_t b1 = (i + 1 < len) ? src[i + 1] : 0;
    uint32_t b2 = (i + 2 < len) ? src[i + 2] : 0;
    uint32_t triple = (b0 << 16) | (b1 << 8) | b2;
    dst[w++] = B64_TABLE[(triple >> 18) & 0x3F];
    dst[w++] = B64_TABLE[(triple >> 12) & 0x3F];
    dst[w++] = (i + 1 < len) ? B64_TABLE[(triple >> 6) & 0x3F] : '=';
    dst[w++] = (i + 2 < len) ? B64_TABLE[triple & 0x3F] : '=';
  }
  dst[w] = '\0';
  return w;
}

static int b64_val(unsigned char c) {
  if (c >= 'A' && c <= 'Z') return c - 'A';
  if (c >= 'a' && c <= 'z') return c - 'a' + 26;
  if (c >= '0' && c <= '9') return c - '0' + 52;
  if (c == '+') return 62;
  if (c == '/') return 63;
  return -1;
}

int hald_base64_decode(const char *src, uint8_t *dst, size_t dst_cap) {
  if (!src || !dst) return -1;
  size_t len = strlen(src);
  size_t w = 0;
  uint32_t accum = 0;
  int bits = 0;
  for (size_t i = 0; i < len; i++) {
    unsigned char c = (unsigned char)src[i];
    if (c == '=' || isspace(c)) continue;
    int v = b64_val(c);
    if (v < 0) return -1;
    accum = (accum << 6) | (uint32_t)v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (w >= dst_cap) return -1;
      dst[w++] = (uint8_t)((accum >> bits) & 0xFF);
    }
  }
  return (int)w;
}

bool hald_is_safe_id(const char *s) {
  if (!s || !s[0]) return false;
  size_t len = strlen(s);
  if (len > 96) return false;
  if (strstr(s, "..") != NULL) return false;
  for (size_t i = 0; i < len; i++) {
    unsigned char c = (unsigned char)s[i];
    if (!(isalnum(c) || c == '.' || c == '-' || c == '_')) {
      return false;
    }
  }
  return true;
}

bool hald_is_safe_rel_path(const char *s) {
  if (!s) return false;
  size_t len = strlen(s);
  if (len == 0 || len > 512) return false;
  if (strchr(s, '\\') != NULL) return false;
  if (strstr(s, "..") != NULL) return false;
  return true;
}
