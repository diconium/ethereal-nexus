import path from 'path';
import chalk from 'chalk';
import { existsSync, readdirSync } from 'node:fs';
import { Command } from 'commander';
import { z } from 'zod';
import { handleError } from '../utils/handle-error';
import { logger } from '../utils/logger';
import { getConfig } from '../utils/get-config';
import { getTarExcludeList, ignoreCommonFiles } from '../utils/get-tar-exclude-list';
import { createTar } from '../utils/create-tar';
import ora from 'ora';
import { nexus } from '../lib/services/nexus';

const publishOptionsSchema = z.object({
  components: z.array(z.string()).optional(),
  yes: z.boolean(),
  overwrite: z.boolean(),
  all: z.boolean(),
  path: z.string().optional()
});

export const publish = new Command()
  .name('publish')
  .description('publish a component to your project')
  .argument('[components...]', 'the components to add')
  .option('-y, --yes', 'skip confirmation prompt.', false)
  .option('-o, --overwrite', 'overwrite existing versions.', false)
  .option('-a, --all', 'add all available components', false)
  .option('-p, --path <path>', 'the path to .ethereal folder where the component are.')
  .action(async (components, opts) => {
    try {
      const options = publishOptionsSchema.parse({
        components,
        ...opts
      });
      if (!options.all && !options.components?.length) {
        logger.warn(
          `Either [components...] or --all need to be passed.`
        );
        process.exit(1);
      }

      const config = await getConfig();
      if (!config) {
        logger.warn(
          `Configuration is missing. Please run ${chalk.green(
            `'init'`
          )} to create an .etherealrc file.`
        );
        process.exit(1);
      }

      const distPath = config?.path;
      if (!distPath || !existsSync(distPath)) {
        logger.error(`The path ${distPath} does not exist. Please try again.`);
        process.exit(1);
      }

      const selectedComponents = options.all
        ? readdirSync(distPath).filter(folder => !ignoreCommonFiles.includes(folder))
        : options.components!;

      const componentPaths = selectedComponents.map(folder => path.resolve(distPath, folder));
      const excludeList = getTarExcludeList();
      const spinner = ora({
        discardStdin: false,
        text: `${chalk.green('Taring files...\n')}`
      }).start();
      for (const folder of componentPaths) {
        spinner.text = `Taring ${folder}...\n`;
        await createTar(folder, excludeList);
        spinner.stopAndPersist({
          text: folder,
          symbol: chalk.green('✔')
        });
      }

      spinner.start(`Publishing...\n`);
      for (const folder of componentPaths) {
        spinner.text = `Publishing ${folder}...\n`;
        const tar = `${folder}/ethereal_nexus.tar.gz`;
        try {
          const result = await nexus.publish(tar);
          spinner.stopAndPersist({
            text: folder,
            symbol: chalk.green('✔')
          });

          if(result === 409) {
            logger.warn('Some assets were already present.');
          }
        } catch (e) {
          logger.error(`Failed to publish ${tar}.`, e);
          process.exit(1);
        }
      }
      spinner.stop();

      logger.info("")
      spinner.succeed(`Done.`);
      logger.info(
        `${chalk.green(
          "Success!"
        )} You may now start using your components.`
      )
    } catch (error) {
      handleError(error);
    }
  });
