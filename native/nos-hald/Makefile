CC ?= gcc
CFLAGS := -std=c11 -O2 -Wall -Wextra -Werror -D_POSIX_C_SOURCE=200809L -D_GNU_SOURCE -Isrc
LDFLAGS := -lutil

PREFIX ?= /usr/local
BINDIR := $(PREFIX)/bin

CORE_SRCS := src/hald_util.c src/proc_metrics.c src/cgroup_ctrl.c src/pty_mgr.c src/sys_hal.c
CORE_OBJS := $(CORE_SRCS:.c=.o)
DAEMON_OBJ := src/main.o
TEST_OBJ := tests/test_hald.o

.PHONY: all test install clean

all: nos-hald

nos-hald: $(CORE_OBJS) $(DAEMON_OBJ)
	$(CC) $(CFLAGS) -o $@ $^ $(LDFLAGS)

nos-hald-test: $(CORE_OBJS) $(TEST_OBJ)
	$(CC) $(CFLAGS) -o $@ $^ $(LDFLAGS)

%.o: %.c src/hald.h
	$(CC) $(CFLAGS) -c -o $@ $<

test: nos-hald nos-hald-test
	./nos-hald-test

install: nos-hald
	install -d $(DESTDIR)$(BINDIR)
	install -m 0755 nos-hald $(DESTDIR)$(BINDIR)/nos-hald

clean:
	rm -f src/*.o tests/*.o nos-hald nos-hald-test
