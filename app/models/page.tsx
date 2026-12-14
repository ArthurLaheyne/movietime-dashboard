import PageMenu from '@/app/ui/PageMenu';
import TasteModels from '@/app/ui/TasteModels';

export default function ModelsPage() {
  return (
    <main className="flex min-h-screen flex-col items-center px-4 py-10 md:p-24">
      <PageMenu current="models" />
      <TasteModels />
    </main>
  );
}
