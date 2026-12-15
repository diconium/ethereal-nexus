'use server';

import * as projects from './actions';
import type {
  EnvironmentInput,
  FeatureFlagInput,
  ProjectComponentConfigInput,
  ProjectInput,
} from './dto';

export async function deleteComponentConfig(
  id: string,
  projectId: string,
  componentId: string,
) {
  return projects.deleteComponentConfig(id, projectId, componentId);
}

export async function deleteEnvironment(id: string) {
  return projects.deleteEnvironment(id);
}

export async function deleteProject(id: string) {
  return projects.deleteProject(id);
}

export async function upsertComponentConfig(
  config: ProjectComponentConfigInput,
  projectId: string,
  eventType: string,
) {
  return projects.upsertComponentConfig(config, projectId, eventType);
}

export async function upsertEnvironment(environment: EnvironmentInput) {
  return projects.upsertEnvironment(environment);
}

export async function upsertFeatureFlag(flag: FeatureFlagInput) {
  return projects.upsertFeatureFlag(flag);
}

export async function upsertProject(project: ProjectInput) {
  return projects.upsertProject(project);
}
