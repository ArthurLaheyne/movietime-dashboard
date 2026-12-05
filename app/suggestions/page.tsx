import PageMenu from '@/app/ui/PageMenu';
import SuggestionsLab from '@/app/ui/SuggestionsLab';

export default function SuggestionsPage() {
  return (
    <main className="flex min-h-screen flex-col items-center px-4 py-10 md:p-24">
      <PageMenu current="suggestions" />
      <SuggestionsLab />
    </main>
  );
}
