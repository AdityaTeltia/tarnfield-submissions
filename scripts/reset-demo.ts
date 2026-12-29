/** Puts the sample data back from the command line. Works only where DEMO=on, and removes everything people did. */
import { sql } from '../src/db/index';
import { resetDemo, touched, touchedText } from '../src/domain/demo-reset';

const lost = touchedText(await touched());
await resetDemo(null);
console.log(`The samples are back at the start.${lost ? ` Removed: ${lost}.` : ''}`);
await sql.end();
