module.exports = {
  apps: [
    {
      name: 'winsorbrand',
      script: 'node_modules/next/dist/bin/next',
      args: 'start',
      instances: 2,
      exec_mode: 'cluster',
      watch: false,
      max_memory_restart: '650M',
      node_args: '--max-old-space-size=512',
      kill_timeout: 5000,
      exp_backoff_restart_delay: 200,
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
  ],
};
