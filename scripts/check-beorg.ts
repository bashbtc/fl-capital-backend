import { runBeorgCli } from '../src/kyc/beorg-cli.js';

process.exitCode = await runBeorgCli(process.argv.slice(2), process.env);
