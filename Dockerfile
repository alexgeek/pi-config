FROM node:24-bookworm-slim
ARG PI_VERSION=0.84.2
RUN apt-get update \
 && apt-get install -y --no-install-recommends bash ca-certificates git ripgrep fd-find \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g --ignore-scripts @earendil-works/pi-coding-agent@${PI_VERSION}
WORKDIR /workspace
ENTRYPOINT ["pi"]
