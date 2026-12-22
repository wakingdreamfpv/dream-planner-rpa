#!/bin/bash
# Runs every browser suite in tests/e2e and the database / function suites. Build first: npm run build:all
cd "$(dirname "$0")/../.."
python3 -c "import sys; sys.path.insert(0,'tests/e2e'); import harness; harness.ensure_server()"
fails=0
for f in tests/e2e/t_*.py; do
  r=$(timeout 600 python3 "$f" 2>&1); n=$(echo "$r" | grep -c '^FAIL'); tb=$(echo "$r" | grep -c Traceback)
  echo "E2E:$(basename $f) | fails=$n tb=$tb | $(echo "$r" | grep -E 'fails=' | tail -1)"
  [ $n -gt 0 ] && echo "$r" | grep '^FAIL' | head -5; [ $tb -gt 0 ] && echo "$r" | grep -E "Error" | tail -2
  fails=$((fails + n + tb))
done
(cd supabase/tests && for f in rls*.test.mjs; do echo "DB:$f $(node $f 2>&1 | tail -1)"; done)
r=$(node tests/unit_setup_merge.mjs 2>&1); echo "UNIT:setup_merge $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -c '^FAIL'); fails=$((fails + n))
r=$(node tests/unit_live_merge.mjs 2>&1); echo "UNIT:live_merge $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -c '^FAIL'); fails=$((fails + n))
r=$(node tests/unit_own_saves.mjs 2>&1); echo "UNIT:own_saves $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -c "^FAIL"); fails=$((fails + n))
r=$(TZ=Australia/Brisbane node tests/unit_connector.mjs 2>&1); echo "UNIT:connector $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -c '^FAIL'); fails=$((fails + n))
r=$(node tests/unit_connector_crew.mjs 2>&1); echo "UNIT:connector_crew $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -c '^FAIL'); fails=$((fails + n))
r=$(node tests/unit_google_orient.mjs 2>&1); echo "UNIT:google_orient $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -c '^FAIL'); fails=$((fails + n))
r=$(node tests/unit_log_reminder.mjs 2>&1); echo "UNIT:log_reminder $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -cE '^FAIL|Error'); fails=$((fails + n))
r=$(node tests/unit_backup_audit.mjs 2>&1); echo "UNIT:backup_audit $(echo "$r" | tail -1)"; n=$(echo "$r" | grep -cE '^FAIL|Error'); fails=$((fails + n))
echo "ALLDONE fails=$fails"
