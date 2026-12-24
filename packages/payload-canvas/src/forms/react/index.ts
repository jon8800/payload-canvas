// `payload-canvas/forms/react`: the running form for a site's own renderer. The hook and the
// components hold the answers, checks, display conditions, spam values and the submission; the
// site writes only its field views (docs, "Render forms with your own components").
// `values.ts` and `formBlock.ts` are pure, so server components may use them too.

export {
  CANVAS_FORM_MESSAGES,
  CanvasForm,
  CanvasFormProvider,
  FormLookProvider,
  useCanvasForm,
  useCanvasFormContext,
  useFormField,
  useFormLook,
  useFormSubmit,
  type CanvasFormMessages,
  type CanvasFormProps,
  type CanvasFormState,
  type FormFieldState,
  type FormLook,
  type FormStatus,
  type FormSubmitState,
  type UseCanvasFormOptions,
  type UseFormFieldInput,
} from './CanvasForm'
export {
  formBlockView,
  formFieldClasses,
  formFieldOf,
  formPartClasses,
  isFormDoc,
  partAttributesOf,
  type FormBlockView,
  type FormBlockViewInput,
  type FormFieldClasses,
  type PartAttributes,
} from './formBlock'
export { formRichText, type FormRichTextOptions } from './richText'
// The small helpers a renderer needs, so its client components never import `payload-canvas/forms`
// (field blocks, hooks and admin settings).
export { formPicks } from '../answers'
export { acceptPatterns, maxFileBytes } from '../files'
export { isLabelShown, maxFileCount, radioDisplay, withStoredWidth } from '../fieldSettings'
export { formResultAnchor, NO_SCRIPT_FORM_INPUT, NO_SCRIPT_RETURN_INPUT } from '../noScriptResult'
export {
  formAnswerText,
  formConditionValues,
  formInputProblem,
  formRefusal,
  formSubmissionBody,
  initialFormValues,
  isEmptyFormAnswer,
  isFileList,
  isNamedFormField,
  richTextToPlain,
  type FormFailure,
  type FormInputValue,
  type FormInputValues,
  type FormRendererDoc,
  type FormRendererField,
  type FormRendererSettings,
  type FormSubmissionInput,
  type NamedFormField,
} from './values'
