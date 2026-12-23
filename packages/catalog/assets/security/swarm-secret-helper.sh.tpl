#!/bin/sh
# Devera — Docker Swarm secrets helper (create / list / remove from files).
set -eu
usage() {
  echo "usage: $0 create <name> <file> | ls | rm <name>"
}
cmd="${1:-}"
case "$cmd" in
  create)
    [ $# -eq 3 ] || { usage; exit 2; }
    docker secret create "$2" "$3"
    ;;
  ls)
    docker secret ls
    ;;
  rm|remove)
    [ $# -eq 2 ] || { usage; exit 2; }
    docker secret rm "$2"
    ;;
  *)
    usage
    exit 2
    ;;
esac
