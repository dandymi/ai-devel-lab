SHELL := /bin/bash
PREFIX ?= $(HOME)/.local
BINDIR ?= $(PREFIX)/bin

.PHONY: help install uninstall status lint test

help:
	@echo "devera — targets:"
	@echo "  make install    installs the command $(BINDIR)/devera (symlink)"
	@echo "  make uninstall  removes the symlink"
	@echo "  make lint       bash -n + shellcheck (if available)"
	@echo "  make test       non-interactive CLI test"
	@echo "  make status     lab state"

install:
	@mkdir -p "$(BINDIR)"
	@ln -sf "$(CURDIR)/bin/devera" "$(BINDIR)/devera"
	@echo "Installed: $(BINDIR)/devera -> $(CURDIR)/bin/devera"
	@echo "Make sure $(BINDIR) is in your PATH."

uninstall:
	@rm -f "$(BINDIR)/devera"
	@echo "Removed $(BINDIR)/devera"

lint:
	@for f in scripts/*.sh bin/devera; do bash -n "$$f" && echo "OK $$f"; done
	@if command -v shellcheck >/dev/null 2>&1; then \
		shellcheck --severity=error scripts/*.sh bin/devera && echo "shellcheck OK"; \
	else echo "shellcheck not installed (skipping)"; fi

test:
	@./bin/devera --help >/dev/null && echo "OK help"
	@./bin/devera version
	@python3 -m json.tool config/lab-state.example.json >/dev/null && echo "OK lab-state.example.json"

status:
	@./bin/devera status
