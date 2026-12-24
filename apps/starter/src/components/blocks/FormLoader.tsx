'use client'

// The form blocks' code (fields, validation, submit) loads only on pages that render a form.
import dynamic from 'next/dynamic'
import { lazyBlock } from 'payload-canvas/react'

// One module for all three: loaded one by one, each would bring its own copy of the shared parts.
const load = () => import('./formBlocks')

export const FormBlock = lazyBlock(dynamic(() => load().then((module) => module.FormBlock)))
export const FormFieldBlock = lazyBlock(dynamic(() => load().then((module) => module.FormFieldBlock)))
export const FormSubmitBlock = lazyBlock(dynamic(() => load().then((module) => module.FormSubmitBlock)))
