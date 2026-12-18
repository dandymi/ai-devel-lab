SHELL := /bin/bash
PREFIX ?= $(HOME)/.local
BINDIR ?= $(PREFIX)/bin

.PHONY: help install uninstall status lint test

help:
	@echo "ai-devel-lab — targets:"
	@echo "  make install    installa il comando $(BINDIR)/ai-devel-lab (symlink)"
	@echo "  make uninstall  rimuove il symlink"
	@echo "  make lint       bash -n + shellcheck (se disponibile)"
	@echo "  make test       test non interattivo del CLI"
	@echo "  make status     stato del lab"

install:
	@mkdir -p "$(BINDIR)"
	@ln -sf "$(CURDIR)/bin/ai-devel-lab" "$(BINDIR)/ai-devel-lab"
	@echo "Installato: $(BINDIR)/ai-devel-lab -> $(CURDIR)/bin/ai-devel-lab"
	@echo "Assicurati che $(BINDIR) sia nel PATH."

uninstall:
	@rm -f "$(BINDIR)/ai-devel-lab"
	@echo "Rimosso $(BINDIR)/ai-devel-lab"

lint:
	@for f in scripts/*.sh bin/ai-devel-lab; do bash -n "$$f" && echo "OK $$f"; done
	@if command -v shellcheck >/dev/null 2>&1; then \
		shellcheck --severity=error scripts/*.sh bin/ai-devel-lab && echo "shellcheck OK"; \
	else echo "shellcheck non installato (salto)"; fi

test:
	@./bin/ai-devel-lab --help >/dev/null && echo "OK help"
	@./bin/ai-devel-lab version
	@python3 -m json.tool config/lab-state.example.json >/dev/null && echo "OK lab-state.example.json"

status:
	@./bin/ai-devel-lab status
