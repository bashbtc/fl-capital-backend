import 'dotenv/config';
import { runFocusCli } from '../src/company-checks/focus-cli.js';

process.exitCode = await runFocusCli(process.argv.slice(2), process.env);
