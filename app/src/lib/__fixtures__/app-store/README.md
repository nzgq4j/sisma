Test-only certificate chain for `lib/app-store.test.ts`: a throwaway root, an intermediate with Apple's WWDR marker
extension (1.2.840.113635.100.6.2.1) and a signing certificate with the App Store marker (1.2.840.113635.100.6.11.1),
plus a signing certificate without the marker. Generated with openssl on 2026-11-30, valid for 10 years. Not Apple's,
not used outside tests; the keys are not secrets.
