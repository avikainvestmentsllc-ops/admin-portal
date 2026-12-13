#!/bin/sh
# Runs at container start (nginx image: /docker-entrypoint.d/). Writes /config.js from the
# container's VITE_* env vars, so one image serves any environment. A failure here stops the container.
#
#   APP_ENV              required: test | production
#   APP_REQUIRED_CONFIG  VITE_* vars that must be set (baked in by the Dockerfile per app)
set -eu
OUT="${CONFIG_OUT:-/usr/share/nginx/html/config.js}"

fail() { echo "write-config: $*" >&2; exit 1; }

case "${APP_ENV:-}" in
    test|production) ;;
    *) fail "APP_ENV must be 'test' or 'production' (got '${APP_ENV:-}')" ;;
esac

for key in ${APP_REQUIRED_CONFIG:-}; do
    eval "val=\${$key:-}"
    [ -n "$val" ] || fail "$key is not set"
done

# Same guard the production vite build had: only a publishable key may reach the browser, live only
# in production, never a live key on test.
STRIPE="${VITE_STRIPE_PUBLISHABLE_KEY:-}"
if [ -n "$STRIPE" ]; then
    case "$STRIPE" in pk_*) ;; *) fail "VITE_STRIPE_PUBLISHABLE_KEY must be a publishable key (pk_...)" ;; esac
    case "$APP_ENV:$STRIPE" in
        production:pk_live_*|test:pk_test_*) ;;
        production:*) fail "production needs a pk_live_ Stripe key" ;;
        *) fail "a non-production environment must use a pk_test_ Stripe key" ;;
    esac
fi

# JSON-escape each value (\, " and < so a value can't close the script).
awk 'BEGIN {
    printf "window.__APP_CONFIG__ = {"
    sep = ""
    for (k in ENVIRON) if (k ~ /^VITE_[A-Z0-9_]+$/) {
        v = ENVIRON[k]
        gsub(/\\/, "\\\\", v); gsub(/"/, "\\\"", v); gsub(/</, "\\u003c", v)
        printf "%s\n  \"%s\": \"%s\"", sep, k, v
        sep = ","
    }
    print "\n};"
}' > "$OUT"

echo "write-config: $OUT for $APP_ENV with $(grep -o '"VITE_[A-Z0-9_]*"' "$OUT" | tr -d '"' | tr '\n' ' ')"
