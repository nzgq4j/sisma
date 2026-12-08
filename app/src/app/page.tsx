// Public overview website (components/site/HomePage.tsx), with the app's structured data for search engines.
import { Home } from '@/components/site/HomePage';
import { JsonLd, appGraph } from '@/lib/structured-data';
import { inDepthTeasers } from '@/lib/library-teasers';

export default async function Page() {
  return <><JsonLd graph={appGraph()} /><Home inDepth={await inDepthTeasers()} /></>;
}
