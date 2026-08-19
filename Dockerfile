FROM node:24-bookworm-slim
ARG PI_VERSION=0.84.2
RUN apt-get update \
 && apt-get install -y --no-install-recommends bash ca-certificates git ripgrep fd-find \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g --ignore-scripts @earendil-works/pi-coding-agent@${PI_VERSION}
# Fallback copy of the parser at the last resolution hop. The extension's own
# node_modules (via the ./agent mount) wins when present; this stops a fresh clone
# with no host-side install from silently running pi with no guard rails at all.
ARG UNBASH_VERSION=4.0.10
RUN mkdir -p /tmp/u /node_modules \
 && cd /tmp/u && npm init -y >/dev/null \
 && npm install --no-save --ignore-scripts unbash@${UNBASH_VERSION} \
 && cp -r /tmp/u/node_modules/unbash /node_modules/ && rm -rf /tmp/u
WORKDIR /workspace
ENTRYPOINT ["pi"]
