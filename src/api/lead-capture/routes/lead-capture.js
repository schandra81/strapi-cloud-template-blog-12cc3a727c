'use strict';

// Public routes for the gated-download flow. We intentionally do NOT expose the
// core CRUD routes (no public find/create on leads). `auth: false` makes these
// reachable without an API token (the website proxy + the email link call them).
module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/lead-captures/resource-info/:slug',
      handler: 'lead-capture.resourceInfo',
      config: { auth: false },
    },
    {
      method: 'POST',
      path: '/lead-captures/get-resource',
      handler: 'lead-capture.getResource',
      config: { auth: false },
    },
    {
      method: 'GET',
      path: '/lead-captures/download/:token',
      handler: 'lead-capture.download',
      config: { auth: false },
    },
  ],
};
