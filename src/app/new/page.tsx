import { mayNotWrite } from '@/domain/broker';
import { NewFile } from '@/ui/NewFile';
import { redirect } from 'next/navigation';
import { requireUser } from '../session';

export const metadata = { title: 'Add a submission' };
export default async function New() {
  if (mayNotWrite(await requireUser())) redirect('/records');
  return <main className="new"><h1>Add a submission</h1><p>For one that did not come through the shared inbox. The agents read it the same way as any other.</p>
    <p>This is a demonstration, and everyone using it can open what you add. Use made-up papers.</p><NewFile /></main>;
}
