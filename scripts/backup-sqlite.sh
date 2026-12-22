#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -ne 2 ]; then
  echo 'Usage: backup-sqlite.sh /absolute/harbor.db /absolute/backup.db' >&2
  exit 2
fi
# SQLite's online backup API gives a consistent snapshot while the application is writing.
node --input-type=module - "$1" "$2" <<'NODE'
import { DatabaseSync } from 'node:sqlite';
import { backup } from 'node:sqlite';
const [source,destination]=process.argv.slice(2);
const db=new DatabaseSync(source,{readOnly:true});
await backup(db,destination);db.close();
console.log('SQLite backup completed.');
NODE
