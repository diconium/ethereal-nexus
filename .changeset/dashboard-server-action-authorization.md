---
'@ethereal-nexus/dashboard': patch
---

Fix dashboard access controls by requiring authenticated sessions and checking permissions for protected Server Actions. Keep internal helpers server-only and restrict CLI authentication callbacks to loopback addresses.
