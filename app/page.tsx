import PageMenu from '@/app/ui/PageMenu';
import HomeStats from '@/app/ui/HomeStats';

export default function Page() {
  return (
    <main className="flex min-h-screen flex-col items-center px-4 py-10 md:p-24">
      <PageMenu current="home" />
      <HomeStats />
    </main>
  );
}
