# check-http-status command line tool.
# docker run --rm ghcr.io/trunkcode/check-http-status https://www.example.com
FROM node:24-alpine

LABEL org.opencontainers.image.title="check-http-status" \
      org.opencontainers.image.description="Crawl a website or check a list of URLs for HTTP status codes, redirect chains and broken links." \
      org.opencontainers.image.source="https://github.com/trunkcode/check-http-status" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY LICENSE index.js index.d.ts schema.json ./
COPY bin ./bin
COPY lib ./lib

RUN chmod +x bin/check-http-status.js \
 && ln -s /app/bin/check-http-status.js /usr/local/bin/check-http-status \
 && mkdir /work \
 && chown node:node /work

# Reports saved with -o land in /work; mount a folder there to keep them.
WORKDIR /work
USER node

ENTRYPOINT ["check-http-status"]
CMD ["--help"]
