import { main, nodeIO } from './cli';

process.exitCode = main(process.argv.slice(2), nodeIO());
