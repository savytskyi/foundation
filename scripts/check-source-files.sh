#!/usr/bin/env bash
set -euo pipefail

git ls-files | awk '
  /(^|\/)\.env\.example$/ || $0 == "apps/api/.env.test" ||
    $0 == "apps/api/src/__tests__/fixtures/service-account.json" ||
    $0 == "apps/mobile-react-native/firebase.json" { next }
  /^docs\/react-native-parity\// || /^apps\/api\/src\/generated\/prisma\// ||
    /^apps\/mobile-react-native\/(ACCEPTANCE\.md$|DEVICE_ACCEPTANCE\.md$|evidence\/|\.expo\/|android\/|ios\/)/ ||
    /\.(jks|keystore|p8|p12|pfx|pem|key)$/ ||
    /(^|\/)(\.env($|\.)|key\.properties$|google-services\.json$|GoogleService-Info\.plist$)/ ||
    /service[-_]?account.*\.json$/ || /serviceAccount.*\.json$/ ||
    /(^|\/)(\.aws|\.codex|\.agents|\.claude|\.serena)\// || /\.local\.(md|properties|xcconfig)$/ ||
    /(^|\/)(local.properties|firebase.json|\.DS_Store|\.npmrc|\.gitmodules)$/ ||
    /(^|\/)(node_modules|dist|build|coverage|Pods|ephemeral|DerivedData|xcuserdata|\.gradle|\.dart_tool|\.fvm|\.idea|\.vscode|\.vercel|playwright-report|test-results)\// ||
    /(^|\/)(AUDIT|[^\/]*_REPORT|[^\/]*_REVIEW[^\/]*|REMEDIATION_HANDOVER|OWNER_ACTIONS)\.md$/ ||
    /\.(apk|aab|ipa|aar|jar|tsbuildinfo|log|dylib|dll|so|sqlite3?|db|dump)$/ || /\.(sqlite3?|db)-[^\/]+$/ {
    print "Unexpected source snapshot path: " $0
    found = 1
  }
  END { exit found }
'
