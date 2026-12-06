const pbHost = process.env.PB_HOST || '127.0.0.1';
const pbPort = process.env.PB_PORT || '8091';

module.exports = {
  apps: [
    {
      name: 'tug777-platform',
      script: './node_modules/.bin/tsx',
      args: 'server.ts',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 3000,
        JAVA_HOME: process.env.JAVA_HOME || '/usr/lib/jvm/java-17-openjdk-amd64',
        ANDROID_HOME: process.env.ANDROID_HOME || '/opt/android-sdk',
        ANDROID_SDK_ROOT: process.env.ANDROID_SDK_ROOT || '/opt/android-sdk',
      },
      max_memory_restart: '900M',
      restart_delay: 2000,
    },
    {
      name: 'tug777-pocketbase',
      script: '/opt/tug777-standalone/pocketbase',
      args: `serve --http=${pbHost}:${pbPort} --dir=/opt/tug777-standalone/pb_data`,
      autorestart: true,
      restart_delay: 2000,
    },
  ],
};
