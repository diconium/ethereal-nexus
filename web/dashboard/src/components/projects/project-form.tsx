'use client';
import { browserLog } from '@/lib/browser-logger';

import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { TextArea } from '@/components/ui/text-area';
import { zodResolver } from '@hookform/resolvers/zod';
import React from 'react';
import { toast } from 'sonner';
import { ProjectInput, projectInputSchema } from '@/data/projects/dto';
import { upsertProject } from '@/data/projects/client-actions';
import { useSession } from 'next-auth/react';

type ProjectsFormProps = {
  project?: ProjectInput;
  onComplete?: () => void;
  onCancel?: () => void;
};

export default function ProjectsForm({
  project,
  onComplete,
  onCancel,
}: ProjectsFormProps) {
  const { data: session } = useSession();
  const hasWritePermissions =
    !project ||
    session?.user?.role === 'admin' ||
    (project?.id &&
      session?.permissions &&
      ['write', 'manage'].includes(session?.permissions[project.id] || ''));

  const form: any = useForm<ProjectInput>({
    resolver: zodResolver(projectInputSchema as any),
    defaultValues: project ?? {},
  });
  const onSubmit = async (data: ProjectInput) => {
    const isUpdate = !!project?.id;

    browserLog.info(
      `Project form submission started: ${isUpdate ? 'updating' : 'creating'} project`,
      {
        operation: 'project-form-submit',
        action: isUpdate ? 'update' : 'create',
        projectId: project?.id,
        projectName: data.name,
        hasWritePermissions,
        userId: session?.user?.id,
      },
    );

    try {
      const projects = await upsertProject({
        id: project?.id,
        ...data,
      });

      if (!projects.success) {
        browserLog.warn(`Failed to ${isUpdate ? 'update' : 'create'} project`, {
          operation: 'project-form-submit',
          action: isUpdate ? 'update' : 'create',
          projectId: project?.id,
          projectName: data.name,
          errorMessage: projects.error || 'Unknown error',
        });

        toast(
          `Failed to ${data.id ? 'update' : 'create'} project "${data.name}"!`,
        );
        return;
      }

      browserLog.info(
        `Project ${isUpdate ? 'updated' : 'created'} successfully`,
        {
          operation: 'project-form-submit',
          action: isUpdate ? 'update' : 'create',
          projectId: projects.data?.id || project?.id,
          projectName: data.name,
        },
      );

      toast(`Project ${project?.id ? 'update' : 'create'}d successfully!`);

      if (onComplete) {
        onComplete();
      }
    } catch (error) {
      browserLog.error(
        `Unexpected error during project ${isUpdate ? 'update' : 'creation'}`,
        error as Error,
        {
          operation: 'project-form-submit',
          action: isUpdate ? 'update' : 'create',
          projectId: project?.id,
          projectName: data.name,
        },
      );

      toast(`An unexpected error occurred. Please try again.`);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="transition-colors text-muted-foreground font-bold">
                Name
              </FormLabel>
              <FormControl>
                <Input
                  disabled={!hasWritePermissions}
                  placeholder="Name"
                  {...field}
                  className="bg-white dark:bg-transparent font-bold"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="transition-colors text-muted-foreground font-bold">
                Description
              </FormLabel>
              <FormControl>
                <TextArea
                  disabled={!hasWritePermissions}
                  placeholder="Description"
                  {...field}
                  rows={5}
                  className="bg-white dark:bg-transparent"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex items-center gap-14">
          {onCancel && (
            <Button
              onClick={onCancel}
              variant="ghost"
              className="text-accent font-bold text-base p-0"
            >
              Cancel
            </Button>
          )}
          <Button
            disabled={!hasWritePermissions}
            type="submit"
            size="default"
          >{`${project?.id ? 'Save' : 'Create project'}`}</Button>
        </div>
      </form>
    </Form>
  );
}
