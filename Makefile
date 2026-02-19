SHELL := /bin/bash

.PHONY: dev build migrate migrate-go migrate-python test test-go test-python test-frontend test-e2e-ui e2e cleanup load-read load-mixed \
		infra-gcp-apply infra-gcp-destroy infra-aws-apply infra-aws-destroy deploy-prod rollback-prod list-releases-prod

dev:
	docker compose up --build

build:
	docker compose build

migrate: migrate-go

migrate-go:
	docker compose run --rm backend-go /app/server migrate up

migrate-python:
	docker compose --profile python run --rm backend-python python -m app.db.migrate up

test: test-go test-python test-frontend

test-go:
	cd backend-go && go test ./...

test-python:
	cd backend-python && python3.11 -m pytest -q

test-frontend:
	cd frontend && npm test -- --run

test-e2e-ui:
	cd frontend && npm run test:e2e

e2e:
	python3 scripts/e2e_smoke.py

load-read:
	k6 run load-tests/event-read-heavy.js

load-mixed:
	k6 run load-tests/event-mixed-voting.js

cleanup:
	docker compose run --rm backend-go /app/server cleanup

infra-gcp-apply:
	./scripts/infra_gcp_apply.sh

infra-gcp-destroy:
	./scripts/infra_gcp_destroy.sh

infra-aws-apply:
	./scripts/infra_aws_apply.sh

infra-aws-destroy:
	./scripts/infra_aws_destroy.sh

deploy-prod:
	./scripts/release_prod.sh

rollback-prod:
	./scripts/rollback_prod.sh $(RELEASE_ID)

list-releases-prod:
	./scripts/list_releases_prod.sh
