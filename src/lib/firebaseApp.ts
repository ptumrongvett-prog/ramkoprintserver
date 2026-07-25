/**
 * Firebase app bootstrap (public web config — safe to ship).
 * Hosting + Firestore live in project a1-ramko-ai-agent.
 */
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app'
import { getFirestore, type Firestore } from 'firebase/firestore'

export const FIREBASE_WEB_CONFIG = {
  apiKey: 'AIzaSyB5WWHsxlUusdU682APJ3bzZp3bFeXydQM',
  authDomain: 'a1-ramko-ai-agent.firebaseapp.com',
  projectId: 'a1-ramko-ai-agent',
  storageBucket: 'a1-ramko-ai-agent.firebasestorage.app',
  messagingSenderId: '639306213501',
  appId: '1:639306213501:web:082c5fafbad2a6bbb4a914',
  measurementId: 'G-MHEJKYM384',
} as const

let app: FirebaseApp | null = null
let db: Firestore | null = null

export function getFirebaseApp(): FirebaseApp {
  if (app) return app
  app = getApps().length ? getApps()[0]! : initializeApp(FIREBASE_WEB_CONFIG)
  return app
}

export function getDb(): Firestore {
  if (db) return db
  db = getFirestore(getFirebaseApp())
  return db
}
