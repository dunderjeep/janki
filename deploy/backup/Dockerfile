# janki's nightly database backup on Railway (service "backup", a cron job).
# Dumps the postgis service into the janki-files bucket and exits.
FROM postgres:16-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY deploy/backup/backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh
CMD ["/usr/local/bin/backup.sh"]
