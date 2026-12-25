'use strict';

// Backward-compatible route alias. The previous email/password account API has
// been retired. Both the old URL and /api/uuid-skin-network now execute the same
// UUID-only implementation and cannot request a Lamanor account session.
module.exports = require('./uuid-skin-network');
