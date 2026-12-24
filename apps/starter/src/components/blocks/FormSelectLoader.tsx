'use client'

// The dropdown and its library (Base UI) load only for forms that have a dropdown. The server still
// renders it, so nothing moves when it arrives.
import dynamic from 'next/dynamic'

export const FormSelect = dynamic(() => import('./FormSelect').then((module) => module.FormSelect))
