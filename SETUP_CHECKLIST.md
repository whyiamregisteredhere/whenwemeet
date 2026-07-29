# Setup Checklist

Verify your development machine is ready to work on WhenWeMeet. Use this checklist to catch missing dependencies early.

## Prerequisites

### System

- [ ] macOS 12+ or Linux (Ubuntu 20.04+)
- [ ] 8GB RAM minimum (16GB recommended)
- [ ] 10GB free disk space
- [ ] Admin access for package installation

### Version Control

- [ ] Git 2.30+ installed
  ```bash
  git --version  # Should print 2.30 or higher
  ```

- [ ] SSH key for GitHub
  ```bash
  ls ~/.ssh/id_ed25519 || ls ~/.ssh/id_rsa
  ```
  If missing, see [GitHub SSH setup](https://docs.github.com/en/authentication/connecting-to-github-with-ssh)

### Node.js & npm

- [ ] Node.js 18+ installed
  ```bash
  node --version  # Should print v18.0.0 or higher
  ```

- [ ] npm 9+ installed
  ```bash
  npm --version   # Should print 9.0.0 or higher
  ```

**Install Node.js**:

```bash
# macOS (using Homebrew)
brew install node@18

# Ubuntu
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# Or use nvm (recommended)
curl https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
nvm install 18
```

### Go

- [ ] Go 1.22+ installed
  ```bash
  go version  # Should print go1.22 or higher
  ```

**Install Go**:

```bash
# macOS
brew install go@1.22

# Ubuntu
wget https://go.dev/dl/go1.22.0.linux-amd64.tar.gz
sudo tar -C /usr/local -xzf go1.22.0.linux-amd64.tar.gz
export PATH=$PATH:/usr/local/go/bin
```

### Python

- [ ] Python 3.10+ installed
  ```bash
  python3 --version  # Should print 3.10.0 or higher
  ```

**Install Python**:

```bash
# macOS
brew install python@3.10

# Ubuntu
sudo apt-get install -y python3.10 python3-pip
```

### Docker & Docker Compose

- [ ] Docker installed and running
  ```bash
  docker --version
  docker ps  # Should not error
  ```

- [ ] Docker Compose 2.0+ installed
  ```bash
  docker compose version  # Should print 2.0.0 or higher
  ```

**Install Docker**:

```bash
# macOS: Use Docker Desktop
# https://www.docker.com/products/docker-desktop

# Ubuntu
sudo apt-get install -y docker.io docker-compose-v2
sudo usermod -aG docker $USER
```

## Repository Setup

### 1. Clone Repository

```bash
git clone https://github.com/whyiamregisteredhere/whenwemeet.git
cd whenwemeet
```

### 2. Copy Environment Files

- [ ] Copy `.env.example` to `.env`
  ```bash
  cp .env.example .env
  ```

- [ ] Copy `deploy/.env.prod.example` to `deploy/.env.prod`
  ```bash
  cp deploy/.env.prod.example deploy/.env.prod
  ```

- [ ] Edit `.env` with local values (database, API URL, etc.)
  ```bash
  # .env (local only, never commit)
  DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whenwemeet
  REDIS_URL=redis://localhost:6379
  VITE_API_URL=http://localhost:8080
  ```

### 3. Install Dependencies

- [ ] Frontend dependencies
  ```bash
  cd frontend
  npm ci  # Use ci for reproducible installs
  cd ..
  ```

- [ ] Backend (Go) - no install needed, dependencies managed by go.mod
  ```bash
  cd backend-go && go mod download && cd ..
  ```

- [ ] Backend (Python) - optional, only needed for admin panel
  ```bash
  cd backend-python
  python3 -m venv venv
  source venv/bin/activate  # or venv\Scripts\activate on Windows
  pip install -r requirements.txt
  cd ..
  ```

## Build & Start

### 1. Build Local Images

- [ ] Build Docker images
  ```bash
  ./tools/build.sh
  ```
  Should output: `✓ Frontend image built` and `✓ API image built`

### 2. Start Services

- [ ] Start local stack
  ```bash
  ./tools/start.sh
  ```
  Should start 4 containers (frontend, api, db, redis).

- [ ] Verify containers running
  ```bash
  docker ps
  # Should show: whenwemeet-frontend, whenwemeet-api, whenwemeet-db, whenwemeet-redis
  ```

### 3. Access the App

- [ ] Frontend loads at http://localhost:5173
  ```bash
  curl -s http://localhost:5173/ | head -20  # Should return HTML
  ```

- [ ] API health check at http://localhost:8080/healthz
  ```bash
  curl -s http://localhost:8080/healthz | jq
  # Should return: { "status": "ok", "uptime": "..." }
  ```

## Testing

### 1. Unit Tests

- [ ] Frontend unit tests pass
  ```bash
  cd frontend
  npm test -- --run
  cd ..
  ```
  Should output: `242 passed`

- [ ] Backend tests pass
  ```bash
  cd backend-go && go test ./... && cd ..
  ```
  Should output: `ok` for each package

### 2. Full Test Gate

- [ ] Run complete test suite
  ```bash
  ./tools/tests.sh
  ```
  Should output: `All requested test suites passed.`

## Common Issues

### Port Already in Use

**Error**: `Error: bind: address already in use`

**Solution**:
```bash
# Find process using port 8080 (or 5173, 5432, 6379)
lsof -i :8080

# Kill the process
kill -9 <PID>

# Or change port in .env and docker-compose.yml
```

### Database Connection Failed

**Error**: `Error: FATAL: password authentication failed for user "postgres"`

**Solution**:
```bash
# Check database is running
docker ps | grep whenwemeet-db

# Check credentials in .env
grep DATABASE_URL .env

# Reset database
docker compose down -v
./tools/start.sh
```

### Node Modules Incompatible

**Error**: `ERESOLVE unable to resolve dependency tree`

**Solution**:
```bash
cd frontend
rm -rf node_modules package-lock.json
npm ci
cd ..
```

### Go Module Download Failed

**Error**: `go: github.com/some/module@v1.0.0: reading ... at 2.0.0: unknown revision`

**Solution**:
```bash
cd backend-go
go get -u all
go mod tidy
cd ..
```

### Docker Daemon Not Running

**Error**: `Cannot connect to the Docker daemon`

**Solution**:
```bash
# macOS: Start Docker Desktop from Applications
# Ubuntu: Start daemon
sudo systemctl start docker
```

### Permission Denied on tools/

**Error**: `bash: ./tools/build.sh: Permission denied`

**Solution**:
```bash
chmod +x tools/*.sh
```

## Verify Everything Works

Run this script to verify your setup:

```bash
#!/bin/bash
set -e

echo "✓ Checking git..."
git --version

echo "✓ Checking Node..."
node --version
npm --version

echo "✓ Checking Go..."
go version

echo "✓ Checking Python..."
python3 --version

echo "✓ Checking Docker..."
docker --version
docker ps > /dev/null

echo "✓ Checking .env files..."
[ -f .env ] || cp .env.example .env
[ -f deploy/.env.prod ] || cp deploy/.env.prod.example deploy/.env.prod

echo "✓ Checking repo files..."
[ -f frontend/package.json ]
[ -f backend-go/go.mod ]
[ -d tools ]

echo "✓ All checks passed! Ready to develop."
```

Save this as `verify_setup.sh`, make it executable, and run:

```bash
chmod +x verify_setup.sh
./verify_setup.sh
```

## Next Steps

- [ ] Read [docs/DEVELOPMENT.md](/docs/DEVELOPMENT.md) for workflow guide
- [ ] Check [docs/REPO_RULES.md](/docs/REPO_RULES.md) for contribution guidelines
- [ ] Try the fast iteration workflow:
  ```bash
  ./tools/smoke_create_event.sh
  ./tools/smoke_event_page.sh
  ```

## Getting Help

- Stuck? See [TROUBLESHOOTING.md](/TROUBLESHOOTING.md)
- Questions? Open an issue or ask in discussions
- PRs? Read [CONTRIBUTING.md](/CONTRIBUTING.md)
