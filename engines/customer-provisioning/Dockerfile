FROM node:22-bookworm-slim

WORKDIR /app
ENV COREPACK_HOME=/opt/corepack
RUN mkdir -p /opt/corepack && corepack enable && corepack prepare pnpm@9.15.4 --activate && chown -R node:node /opt/corepack
COPY --chown=node:node . .
RUN pnpm install --prod --filter @highvalue/banking-eos-customer-provisioning...

USER node
ENV NODE_ENV=production
ENV BANKING_EOS_HOST=0.0.0.0
ENV BANKING_EOS_ALLOW_PRIVATE_BIND=true
ENV PORT=8787
EXPOSE 8787
CMD ["pnpm", "--dir", "engines/customer-provisioning", "start:customer"]
