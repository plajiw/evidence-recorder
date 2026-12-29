# CI image: Node + Chromium + bundled FFmpeg. Usage: docker run --rm -v "$PWD:/work" -w /work evrec record <flow> --base http://app:3000
FROM mcr.microsoft.com/playwright:v1.64.1-noble
WORKDIR /opt/evrec
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY bin ./bin
COPY src ./src
COPY templates ./templates
COPY schema ./schema
COPY types ./types
ENV EVREC_BROWSER=bundled EVREC_OUTPUT=/work/.evrec/evidence
ENTRYPOINT ["node", "/opt/evrec/bin/evrec.js"]
