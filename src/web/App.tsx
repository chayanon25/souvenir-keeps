import { appName } from '@/domain/health'

export function App() {
  return (
    <main className="min-h-screen p-8">
      <h1 className="text-3xl font-semibold">{appName()}</h1>
      <p>หลังบ้านร้าน กำลังพัฒนา</p>
    </main>
  )
}
