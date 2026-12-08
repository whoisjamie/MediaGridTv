# MediaGrid TV — System-Level Deployment Makefile
#
# Quick reference:
#   make deploy       Full redeploy: pull → sync → install → build → migrate → restart
#   make quick        Fast redeploy (backend-only): pull → sync → restart-api
#   make restart      Restart all MediaGrid services
#   make status       Show service status and memory usage
#   make logs         Tail all service logs (Ctrl-C to exit)
#   make health       Run health checks against all backends

.SILENT:
.DEFAULT_GOAL := help

HELPER := sudo /opt/mediagrid/scripts/deploy-helper.sh

.PHONY: help
help:
	echo ""
	echo "  MediaGrid Deployment"
	echo "  ===================="
	echo ""
	echo "  make deploy     Full redeploy (pull → sync → install → build → migrate → restart)"
	echo "  make quick      Fast redeploy for backend changes (pull → sync → restart-api)"
	echo "  make restart    Restart all services"
	echo "  make status     Service status + memory"
	echo "  make logs       Tail all service logs"
	echo "  make health     Health checks"
	echo ""

# ═══ FULL REDEPLOY ══════════════════════════════════════════════
.PHONY: deploy
deploy: pull sync install build migrate restart
	@echo ""
	@echo "✅ deploy complete — all services restarted."
	@$(MAKE) --no-print-directory status

# ═══ FAST REDEPLOY (backend code only, no dependency/schema changes) ═══
.PHONY: quick
quick: pull sync restart-api
	@echo ""
	@echo "✅ quick restart complete — only API was restarted."
	@echo "   Run 'make deploy' if you changed dependencies or the database schema."

# ═══ STEPS ═════════════════════════════════════════════════════════

.PHONY: pull
pull:
	@echo "📥 Pulling latest changes..."
	git pull origin main

.PHONY: sync
sync:
	@echo "📁 Syncing to /opt/mediagrid..."
	$(HELPER) sync

.PHONY: install
install:
	@echo "📦 Installing dependencies..."
	$(HELPER) install

.PHONY: build
build:
	@echo "🏗️  Building admin web..."
	$(HELPER) build

.PHONY: migrate
migrate:
	@echo "🗄️  Running database migrations..."
	$(HELPER) migrate

.PHONY: restart
restart:
	@echo "🔄 Restarting all services..."
	$(HELPER) restart
	@sleep 3
	@echo "   Done."

.PHONY: restart-api
restart-api:
	@echo "🔄 Restarting backend API..."
	$(HELPER) restart-api
	@sleep 2
	@echo "   Done."

.PHONY: status
status:
	@echo ""
	@echo "  MediaGrid Services"
	@echo "  =================="
	@printf "  %-18s %s\n" "seaweedfs:" "$$($(HELPER) status | sed -n '1p')"
	@printf "  %-18s %s\n" "api:" "$$($(HELPER) status | sed -n '2p')"
	@printf "  %-18s %s\n" "media-worker:" "$$($(HELPER) status | sed -n '3p')"
	@printf "  %-18s %s\n" "scheduler:" "$$($(HELPER) status | sed -n '4p')"
	@echo ""
	@systemctl status mediagrid-api --no-pager -l 2>/dev/null | grep -E 'Memory:|Active:' | sed 's/^/  /'

.PHONY: logs
logs:
	$(HELPER) logs

.PHONY: health
health:
	@echo ""
	@echo "  Health Checks"
	@echo "  ============="
	@echo -n "  Backend API:     " && curl -s http://localhost:4000/health | python3 -c "import sys,json;d=json.load(sys.stdin);print('✅',d['data']['status'])" 2>/dev/null || echo "❌ down"
	@echo -n "  Redis:           " && redis-cli -a "XO5GQfl7FL8jbSoWblnzHqICczmYHyLy" ping 2>/dev/null | grep -q PONG && echo "✅ PONG" || echo "❌ down"
	@echo -n "  SeaweedFS:       " && curl -s http://localhost:9333/cluster/status 2>/dev/null | python3 -c "import sys,json;d=json.load(sys.stdin);print('✅ leader:',d.get('Leader','?'))" 2>/dev/null || echo "❌ down"
	@echo -n "  producthunt.uz:  " && curl -sk https://producthunt.uz/health 2>/dev/null | python3 -c "import sys,json;d=json.load(sys.stdin);print('✅',d['data']['status'])" 2>/dev/null || echo "❌ down"
	@echo ""
