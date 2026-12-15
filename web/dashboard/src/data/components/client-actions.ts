'use server';

import * as components from './actions';

export async function deleteComponent(id: string) {
  return components.deleteComponent(id);
}

export async function upsertNewComponent(
  formData: FormData,
  componentName: string,
) {
  return components.upsertNewComponent(formData, componentName);
}
