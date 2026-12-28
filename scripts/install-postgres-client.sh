#!/bin/sh

set -e
apt-get update
apt-get install -y --no-install-recommends ca-certificates postgresql-common
/usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
apt-get install -y --no-install-recommends postgresql-client-18
