FROM node:22-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PORT=3001
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends iptables util-linux && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@10.15.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
RUN pnpm exec playwright install --with-deps --only-shell chromium && chmod -R a+rX /ms-playwright
COPY tsconfig.json build-revision.txt ./
COPY src ./src
RUN pnpm run build
COPY docker/entrypoint.sh /usr/local/bin/play-pdf
RUN chmod 0755 /usr/local/bin/play-pdf
ENV NODE_ENV=production
EXPOSE 3001
ENTRYPOINT ["/usr/local/bin/play-pdf"]
CMD ["node", "dist/index.js"]
