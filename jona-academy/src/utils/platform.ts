import { Capacitor } from '@capacitor/core'

// Në aplikacionin iOS nuk shfaqim çmime dhe blerje (rregulli 3.1.1 i App Store):
// kurset digjitale aty mund të shiten vetëm me In-App Purchase.
// Përdoruesit kanë akses te kurset që kanë blerë tashmë në web.
export const purchasesEnabled = Capacitor.getPlatform() !== 'ios'
