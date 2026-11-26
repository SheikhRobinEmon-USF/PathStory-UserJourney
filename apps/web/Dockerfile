FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
ARG NEXT_PUBLIC_PATHSTORY_API_URL=http://localhost:8000
ENV NEXT_PUBLIC_PATHSTORY_API_URL=$NEXT_PUBLIC_PATHSTORY_API_URL
RUN --mount=type=secret,id=runtime_ca \
    if [ -s /run/secrets/runtime_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/runtime_ca; fi && \
    npm install -g pnpm@11.25.0 && pnpm install --frozen-lockfile && pnpm build

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/out /usr/share/nginx/html
EXPOSE 8080
