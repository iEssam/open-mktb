FROM node:22-bookworm AS deps
WORKDIR /office
COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY scripts/collect-notices.mjs scripts/
COPY app/fonts/geist/OFL.txt app/fonts/geist/OFL.txt
COPY app/fonts/ibm-plex-sans-arabic/OFL.txt app/fonts/ibm-plex-sans-arabic/OFL.txt
RUN node scripts/collect-notices.mjs
COPY LICENSE TRADEMARKS.md THIRD-PARTY.md ./

FROM deps AS operator
COPY scripts/bootstrap-admin.mjs scripts/
COPY supabase/migrations/ supabase/migrations/
COPY deploy/ deploy/

FROM deps AS builder
COPY app app
COPY components components
COPY lib lib
COPY i18n i18n
COPY messages messages
COPY pages pages
COPY public public
COPY scripts/check-*.mjs scripts/
COPY middleware.ts instrumentation*.ts next.config.ts tsconfig.json postcss.config.mjs ./
ARG MKTB_URL
ARG ANON_KEY
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SELF_HOSTED=1 NEXT_PUBLIC_DEMO_MODE=0 REQUIRE_AUTH=1 \
    NEXT_PUBLIC_SITE_URL=$MKTB_URL NEXT_PUBLIC_SUPABASE_URL=$MKTB_URL/backend NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$ANON_KEY
RUN npm run build

FROM node:22-bookworm AS app
WORKDIR /office
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /office/.next-build/standalone ./
COPY --from=builder --chown=node:node /office/.next-build/static ./.next-build/static
COPY --from=builder --chown=node:node /office/public ./public
COPY --from=deps /office/THIRD-PARTY-NOTICES.txt /office/NOTICE-REVIEW.json /office/LICENSE /office/TRADEMARKS.md /office/THIRD-PARTY.md ./
COPY --from=deps /office/app/fonts ./app/fonts
USER node
CMD ["node","server.js"]
