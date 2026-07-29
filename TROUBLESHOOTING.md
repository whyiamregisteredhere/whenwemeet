# Troubleshooting Guide

Common issues and how to fix them.

## Setup & Local Development

### Installation Issues

#### npm ci fails with ERESOLVE

**Error**: `ERESOLVE unable to resolve dependency tree`

**Cause**: Conflicting package versions in npm lockfile.

**Fix**:
```bash
cd frontend
rm -rf node_modules package-lock.json
npm install
cd ..
```

#### Go mod download fails

**Error**: `go get: github.com/xxx/xxx@v1.0.0: reading ... : unknown revision`

**Cause**: Module cache outdated or network issue.

**Fix**:
```bash
cd backend-go
go mod download -x  # With verbose output
go mod tidy
cd ..
```

#### Python venv activation fails

**Error**: `source: command not found` or `activate.bat` not found

**Cause**: Different shell or Windows vs Unix.

**Fix**:
```bash
# macOS/Linux
source backend-python/venv/bin/activate

# Windows (PowerShell)
backend-python\venv\Scripts\Activate.ps1

# Windows (cmd)
backend-python\venv\Scripts\activate.bat
```

### Port Conflicts

#### Port 5173 already in use (frontend)

**Error**: `Error: EADDRINUSE: address already in use :::5173`

**Fix**:
```bash
# Find process
lsof -i :5173

# Kill it
kill -9 <PID>

# Or use different port
VITE_PORT=5174 npm run dev
```

#### Port 8080 already in use (backend)

**Error**: `Error: bind: address already in use`

**Fix**:
```bash
# Find process
lsof -i :8080

# Kill it
kill -9 <PID>

# Or update PORT in .env
echo "PORT=8081" >> .env
./tools/start.sh
```

#### Port 5432 already in use (database)

**Error**: `Error: failed to setup listener socket: bind: address already in use`

**Fix**:
```bash
# Kill existing postgres
lsof -i :5432
kill -9 <PID>

# Or use different port (update docker-compose.yml)
sed -i 's/:5432/:5433/' docker-compose.yml
./tools/start.sh
```

### Docker Issues

#### Docker daemon not running

**Error**: `Cannot connect to the Docker daemon at unix:///var/run/docker.sock`

**Fix**:
```bash
# macOS: Start Docker Desktop from Applications folder
# Ubuntu:
sudo systemctl start docker
sudo systemctl enable docker  # Auto-start on boot

# Verify
docker ps
```

#### Permission denied on docker commands

**Error**: `permission denied while trying to connect to the Docker daemon`

**Fix**:
```bash
# Add user to docker group
sudo usermod -aG docker $USER
newgrp docker

# Or use sudo (not recommended)
sudo docker ps
```

#### Docker image build fails

**Error**: `failed to build: docker: build context exceeds size limit`

**Cause**: `node_modules/` or other large directories not excluded.

**Fix**:
```bash
# Check .dockerignore
cat Dockerfile/.dockerignore

# Rebuild
docker compose build --no-cache
```

#### Container exits immediately

**Error**: `Container exited with code 1` or similar

**Debug**:
```bash
# Check logs
docker compose logs -f api
docker compose logs -f frontend

# Run container interactively
docker run -it whenwemeet-api sh
```

### Database Issues

#### Database connection fails

**Error**: `FATAL: password authentication failed for user "postgres"`

**Cause**: Wrong credentials in `.env` or database not ready.

**Fix**:
```bash
# Check .env
grep DATABASE_URL .env

# Wait for database to be ready
docker compose logs db
sleep 10

# Reset database
docker compose down -v
docker compose up -d db
docker compose exec db psql -U postgres -d whenwemeet -c "\dt"
```

#### Database migration fails

**Error**: `Error: no such table: events` or migration error

**Cause**: Migrations not run or corrupted schema.

**Fix**:
```bash
# Reset database
docker compose down -v
./tools/start.sh

# Or manually run migrations
docker compose exec api /app/migrate up
```

#### Database is full or won't start

**Error**: `FATAL: could not write to file "base/PG_VERSION"`

**Cause**: Disk space or permissions issue.

**Fix**:
```bash
# Check disk space
df -h

# Delete volumes and start fresh
docker compose down -v
./tools/start.sh
```

## Frontend Development

### Build Failures

#### vite build fails

**Error**: `Error: Could not resolve 'xxx'` or similar

**Cause**: Missing import or circular dependency.

**Fix**:
```bash
cd frontend
npm run build  # See full error
# Fix import path or circular ref
npm run build
```

#### TypeScript compilation errors

**Error**: `error TS2322: Type 'xxx' is not assignable to type 'yyy'`

**Cause**: Type mismatch in code.

**Fix**:
```bash
cd frontend
npx tsc --noEmit  # Run type check only
# Fix type errors in code
npm run build
```

### Testing Issues

#### Vitest test fails

**Error**: `TypeError: Cannot read property 'xxx' of undefined`

**Cause**: Component not mounted, API not mocked, or stale state.

**Fix**:
```bash
cd frontend
npm test -- --run <test-file>  # Run single test

# Check mocks in test file
# Verify async operations are awaited
# Clear localStorage between tests
```

#### Playwright E2E test times out

**Error**: `Timeout: waiting for locator('<selector>') to be visible`

**Cause**: UI not rendering, wrong viewport, or async wait issue.

**Fix**:
```bash
cd frontend

# Run single test with debug
npx playwright test e2e/core-lifecycle-smoke.spec.ts --debug

# Check viewport matches test
# Wait for API response before clicking
# Use page.waitForLoadState() if needed

# Run with verbose output
npx playwright test e2e/core-lifecycle-smoke.spec.ts --reporter=verbose
```

#### Playwright can't find element

**Error**: `locator.click: Timeout 30000ms exceeded waiting for element to be visible`

**Cause**: Selector wrong, element hidden, or mobile viewport issue.

**Fix**:
```bash
# Check if element exists
# Use page.locator('text="Button text"') instead of CSS selectors
# Verify mobile-specific UI (collapsed panels, hidden elements)

# Debug in Playwright Inspector
npx playwright test --debug e2e/your-test.spec.ts
```

#### Mobile E2E test passes on desktop but fails on mobile

**Error**: `Error: locator.click: element is not attached to the DOM`

**Cause**: Viewport-specific UI changes (responsive layout).

**Fix**:
```bash
# Check if UI is hidden on mobile viewport (390x844)
# Look for conditional rendering based on viewport
# Add helper function to expand collapsed panels

# Example: Mobile creates "Pick specific times" button
# Desktop doesn't show this button
# Test must account for both cases
```

### Performance Issues

#### npm install is very slow

**Cause**: Network issue or old npm cache.

**Fix**:
```bash
npm cache clean --force
npm ci
```

#### npm run build is very slow

**Cause**: Large bundle or slow transpilation.

**Fix**:
```bash
cd frontend
npm run build:analyze  # See what's contributing to size
# Remove unused dependencies
# Check for circular imports
```

#### Local app feels slow

**Cause**: Development mode overhead, unoptimized React render.

**Fix**:
```bash
# Use production build locally
npm run build
npm run preview

# Or profile with React DevTools
# Check for unnecessary re-renders
```

## Backend Development

### Build Failures

#### go build fails

**Error**: `undefined: someFunction` or similar

**Cause**: Typo, import missing, or build cache stale.

**Fix**:
```bash
cd backend-go
go build ./...
go mod tidy
go build ./...
```

#### go test fails with timeout

**Error**: `test timeout exceeded`

**Cause**: Infinite loop, hanging database, or slow network.

**Fix**:
```bash
# Increase timeout
go test -timeout 30s ./...

# Check for goroutine leaks
go test -race ./...

# Run single test
go test -run TestFunctionName ./...
```

### API Issues

#### API returns 500 error

**Error**: `"error": "internal_error"`

**Cause**: Unhandled exception, database error, or nil pointer.

**Fix**:
```bash
# Check logs
docker compose logs -f api

# Run test to reproduce
go test -run TestCreateEvent ./internal/handlers -v

# Add logging
log.Printf("DEBUG: value = %#v\n", variable)
```

#### API returns 404 not found

**Error**: `"error": "not_found"`

**Cause**: Endpoint doesn't exist, event ID wrong, or typo in route.

**Fix**:
```bash
# Check routes in handlers
grep "POST /events" backend-go/internal/handlers/*.go

# Verify endpoint path
curl -X GET http://localhost:8080/events/evt_123

# Check database query
psql -U postgres -d whenwemeet -c "SELECT * FROM events LIMIT 1;"
```

#### API times out on request

**Error**: `Context deadline exceeded` or similar

**Cause**: Database query too slow, external service timeout, or lock contention.

**Fix**:
```bash
# Check query performance
EXPLAIN ANALYZE SELECT * FROM events WHERE id = 'xxx';

# Add index if needed
CREATE INDEX ON events(id);

# Increase timeout
curl --max-time 30 http://localhost:8080/events/xxx

# Check database logs
docker compose logs -f db
```

### Database Issues

#### Database query returns wrong data

**Error**: Votes count wrong, participant missing, etc.

**Cause**: Query bug, data corruption, or stale cache.

**Fix**:
```bash
# Check data directly
docker compose exec db psql -U postgres -d whenwemeet -c "SELECT * FROM votes WHERE event_id = 'evt_123';"

# Verify query in code
# Add logging: log.Printf("Query result: %#v", rows)

# Check transaction isolation
# Use BEGIN TRANSACTION to ensure consistency
```

#### Database is locked

**Error**: `database is locked` or `another client has locked`

**Cause**: Long-running transaction or concurrent writes.

**Fix**:
```bash
# Kill long-running query
docker compose exec db psql -U postgres -c "SELECT pid, query FROM pg_stat_activity WHERE state != 'idle';"
docker compose exec db psql -U postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE '%your_query%';"

# Or restart database
docker compose restart db
```

## Testing Issues

### Test Suite Failures

#### Full test gate fails: `./tools/tests.sh`

**Error**: Multiple layers fail

**Debug**:
```bash
# Run each layer separately
cd backend-go && go test ./... && cd ..
cd backend-python && python -m pytest && cd ..
cd frontend && npm test -- --run && cd ..
cd frontend && npm run build && cd ..
cd frontend && npm run test:e2e && cd ..

# See which layer failed, then debug that layer
```

#### E2E contract tests fail with flaky timing

**Error**: Test passes sometimes, fails sometimes

**Cause**: Async timing assumptions, slow network, or race condition.

**Fix**:
```bash
# Add explicit waits
page.waitForLoadState('networkidle')
page.waitForSelector(selector)

# Increase timeout for flaky operations
page.click(selector, { timeout: 10000 })

# Use reliable selectors (text > CSS classes)
page.locator('text="Create Event"')

# Check for deterministic test data
// Avoid: Date.now() (can be different on retry)
// Prefer: Fixed timestamps or relative dates
```

#### Test data cleanup fails

**Error**: Database not cleaned between tests

**Cause**: Previous test didn't teardown, or cleanup queries fail.

**Fix**:
```bash
# Add test cleanup
afterEach(async () => {
  await db.clearTestData();
});

// Or use database transactions that auto-rollback
beforeEach(async () => {
  await db.transaction(async () => {
    // Test runs in transaction
    // Automatically rolled back after test
  });
});
```

## Production Issues

### Deployment Failures

#### `./tools/publish_prod.sh` fails at test gate

**Error**: Frontend tests or build fails

**Fix**:
```bash
# Run tests locally first
./tools/tests.sh

# Fix any failures
# Then retry deploy
./tools/publish_prod.sh
```

#### Cloudflare Pages deploy fails

**Error**: `Error: Failed to publish to Cloudflare Pages`

**Cause**: Invalid credentials or project config.

**Fix**:
```bash
# Check credentials
echo $CLOUDFLARE_API_TOKEN | wc -c  # Should be >30 chars

# Check wrangler config
cat wrangler.toml | grep -A 3 "^\[env"

# Rebuild and retry
cd frontend
npm run build
npm run deploy
```

#### GCP deployment fails

**Error**: SSH connection fails or deploy script errors

**Cause**: SSH key wrong, GCP credentials missing, or VM offline.

**Fix**:
```bash
# Check SSH key
ls ~/.ssh/when2plan_ed25519

# Test SSH connection
ssh -i ~/.ssh/when2plan_ed25519 user@your-gcp-vm "echo ok"

# Check GCP credentials
gcloud auth list

# Manually deploy if script fails
ssh -i ~/.ssh/when2plan_ed25519 user@your-gcp-vm
cd /opt/whenwemeet
git pull origin main
./build.sh
systemctl restart whenwemeet
```

### Runtime Issues

#### API returns 502 Bad Gateway

**Error**: Cloudflare Workers can't reach origin

**Cause**: Backend crashed, network issue, or origin unreachable.

**Fix**:
```bash
# Check backend health
curl http://your-api-ip:8080/healthz

# Check CloudFlare edge logs
# Check GCP VM status
gcloud compute instances list

# Restart backend
ssh -i ~/.ssh/when2plan_ed25519 user@your-gcp-vm "systemctl restart whenwemeet"
```

#### High error rate in production

**Error**: Sentry shows spikes, logs show errors

**Cause**: Deployment bug, traffic spike, or infrastructure issue.

**Fix**:
```bash
# Check recent deploys
# Check traffic metrics
# Check error logs for pattern
# Consider rollback if serious

./tools/rollback_bot_gateway.sh  # Bot-specific
# Or manual rollback to previous Git commit
```

## Getting Help

- Check [docs/DEVELOPMENT.md](/docs/DEVELOPMENT.md) for workflow
- See [docs/INCIDENT_RUNBOOK.md](/docs/INCIDENT_RUNBOOK.md) for emergencies
- Ask in GitHub Discussions or open an issue
- Review [docs/REPO_RULES.md](/docs/REPO_RULES.md) for conventions
