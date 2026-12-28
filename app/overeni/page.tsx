import Verification from './Verification'
export const metadata = {
  title: 'Ověření potvrzení | Homeberry',
  robots: { index: false, follow: false },
  referrer: 'no-referrer' as const,
}
export default function Page() {
  return <Verification />
}
