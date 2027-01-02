jest.mock('fs');
jest.mock('uuid');
jest.mock('../../logger');
jest.mock('child_process');

describe('ConfigModule', () => {
  let ConfigModule;
  let fs;
  let logger;
  let uuid;
  let util;
  let originalEnv;

  // Default template config
  const defaultTemplate = {
    uuid: '',
    plexUrl: '',
    plexApiKey: '',
    plexPort: '32400',
    plexLibrarySection: '',
    channelDownloadFrequency: '0 */6 * * *',
    videoResolution: '1080',
    sponsorBlock: {
      enabled: false,
      categories: []
    },
    cookiesEnabled: false,
    customCookiesUploaded: false,
    useTmpForDownloads: false,
    tmpFilePath: '/tmp',
    autoRemoval: {
      enabled: false,
      minDaysOld: 30
    }
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();

    // Store original environment
    originalEnv = { ...process.env };
    delete process.env.DATA_PATH;
    delete process.env.PLATFORM;
    delete process.env.PLEX_URL;
    delete process.env.YOUTARR_COOKIES_FILE;

    // Setup fs mocks
    fs = require('fs');
    fs.existsSync = jest.fn();
    fs.readFileSync = jest.fn();
    fs.writeFileSync = jest.fn();
    fs.mkdirSync = jest.fn();
    fs.watch = jest.fn().mockReturnValue({ close: jest.fn(), on: jest.fn() });
    fs.chmodSync = jest.fn();
    fs.unlinkSync = jest.fn();

    // Setup uuid mock
    uuid = require('uuid');
    uuid.v4 = jest.fn().mockReturnValue('test-uuid-1234');

    // Setup logger mock
    logger = require('../../logger');

    util = require('util');
    jest.spyOn(util, 'promisify');
  });

  afterEach(() => {
    // Restore environment
    process.env = originalEnv;
  });

  describe('Constructor and Initialization', () => {
    test('should create config from template when config.json does not exist', () => {
      // Arrange
      fs.existsSync.mockImplementation((path) => {
        if (path.includes('config.json')) return false;
        if (path.includes('config.example.json')) return true;
        return true;
      });
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.stringContaining('config.json'),
        expect.stringContaining('test-uuid-1234'),
        { mode: 0o640 }
      );
      expect(logger.info).toHaveBeenCalledWith(
        'Auto-creating config.json from config.example.json template'
      );
    });

    test('should load existing config.json when it exists', () => {
      // Arrange
      const existingConfig = { ...defaultTemplate, uuid: 'existing-uuid', plexUrl: 'http://localhost:32400' };
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(existingConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(ConfigModule.getConfig().uuid).toBe('existing-uuid');
      expect(ConfigModule.getConfig().plexUrl).toBe('http://localhost:32400');
    });

    test('should merge missing fields from template into existing config', () => {
      // Arrange
      const existingConfig = { uuid: 'existing-uuid', plexUrl: 'http://localhost:32400' };
      const completeTemplate = { ...defaultTemplate, newField: 'newValue' };
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(existingConfig);
        }
        return JSON.stringify(completeTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.uuid).toBe('existing-uuid'); // Preserved
      expect(config.plexUrl).toBe('http://localhost:32400'); // Preserved
      expect(config.newField).toBe('newValue'); // Added from template
      expect(fs.writeFileSync).toHaveBeenCalled(); // Config saved due to merge
    });

    test('should migrate legacy cronSchedule to channelDownloadFrequency', () => {
      // Arrange
      const legacyConfig = {
        ...defaultTemplate,
        cronSchedule: '0 */4 * * *'
      };
      delete legacyConfig.channelDownloadFrequency;

      const templateWithCronSchedule = {
        ...defaultTemplate,
        cronSchedule: '0 */4 * * *'
      };
      delete templateWithCronSchedule.channelDownloadFrequency;

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(legacyConfig);
        }
        return JSON.stringify(templateWithCronSchedule);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.channelDownloadFrequency).toBe('0 */4 * * *');
      expect(config.cronSchedule).toBeUndefined();
      expect(logger.info).toHaveBeenCalledWith('Migrated legacy cronSchedule field to channelDownloadFrequency');
    });

    test('normalizes schedules below the minimum interval on load', () => {
      const existingConfig = {
        ...defaultTemplate,
        channelDownloadFrequency: '*/5 * * * *',
        watchStatusSyncFrequency: '* * * * *',
        archiveBackfillFrequency: '0,5 2 * * 0',
        autoRemovalFrequency: '0 2 * * *'
      };
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(existingConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      ConfigModule = require('../configModule');

      const config = ConfigModule.getConfig();
      expect(config.channelDownloadFrequency).toBe('*/15 * * * *');
      expect(config.watchStatusSyncFrequency).toBe('*/15 * * * *');
      // The Sunday 02:00 window is kept; only the run five minutes later is dropped.
      expect(config.archiveBackfillFrequency).toBe('0 2 * * 0');
      expect(config.autoRemovalFrequency).toBe('0 2 * * *');
      expect(logger.info).toHaveBeenCalledWith(
        { key: 'channelDownloadFrequency', previous: '*/5 * * * *', replacement: '*/15 * * * *' },
        'Schedule ran more often than the minimum interval; changed on upgrade'
      );
      expect(fs.writeFileSync).toHaveBeenCalled();
    });

    describe('storage limit settings on load', () => {
      const loadWith = (overrides) => {
        const existingConfig = { ...defaultTemplate, ...overrides };
        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockImplementation((path) => JSON.stringify(
          path.includes('config.json') && !path.includes('example') ? existingConfig : defaultTemplate
        ));
        ConfigModule = require('../configModule');
        return ConfigModule.getConfig();
      };

      test('corrects spacing and unit case', () => {
        expect(loadWith({ downloadPauseUsageLimit: '500 gb' }).downloadPauseUsageLimit).toBe('500GB');
      });

      test.each(['lots', '0GB', '1.5TB', 500])('clears the unusable value %p', (value) => {
        expect(loadWith({ downloadPauseMinFreeSpace: value }).downloadPauseMinFreeSpace).toBe('');
      });

      test('keeps valid values unchanged', () => {
        expect(loadWith({ autoRemovalUsageLimit: '2TB' }).autoRemovalUsageLimit).toBe('2TB');
      });

      test('warns and saves when a value is cleared', () => {
        loadWith({ autoRemovalUsageLimit: 'lots' });

        expect(logger.warn).toHaveBeenCalledWith(
          { key: 'autoRemovalUsageLimit', previous: 'lots', replacement: '' },
          'Cleared an invalid storage limit setting'
        );
        expect(fs.writeFileSync).toHaveBeenCalled();
      });
    });

    describe('download feed settings on load', () => {
      const loadWith = (overrides) => {
        const existingConfig = { ...defaultTemplate, ...overrides };
        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockImplementation((path) => JSON.stringify(
          path.includes('config.json') && !path.includes('example') ? existingConfig : defaultTemplate
        ));
        ConfigModule = require('../configModule');
        return ConfigModule.getConfig();
      };

      test('brings a hand-edited item limit inside the limits', () => {
        expect(loadWith({ downloadsFeedItemLimit: 5000 }).downloadsFeedItemLimit).toBe(200);
      });

      test('replaces an unusable item limit with the default', () => {
        expect(loadWith({ downloadsFeedItemLimit: 'lots' }).downloadsFeedItemLimit).toBe(50);
      });

      test('removes unknown media types', () => {
        expect(loadWith({ downloadsFeedMediaTypes: ['short', 'podcast'] }).downloadsFeedMediaTypes).toEqual(['short']);
      });

      test('restores every media type when none is usable', () => {
        expect(loadWith({ downloadsFeedMediaTypes: [] }).downloadsFeedMediaTypes).toEqual(['video', 'short', 'livestream']);
      });

      test('warns and saves when a value is corrected', () => {
        loadWith({ downloadsFeedItemLimit: 5000 });

        expect(logger.warn).toHaveBeenCalledWith(
          { key: 'downloadsFeedItemLimit', previous: 5000, replacement: 200 },
          'Corrected an invalid download feed setting'
        );
        expect(fs.writeFileSync).toHaveBeenCalled();
      });

      test('does not save when the values are already valid', () => {
        loadWith({ downloadsFeedItemLimit: 75, downloadsFeedMediaTypes: ['video'] });

        expect(logger.warn).not.toHaveBeenCalled();
        expect(fs.writeFileSync).not.toHaveBeenCalled();
      });
    });

    describe('Sonarr/Radarr bridge settings on load', () => {
      const loadWith = (overrides) => {
        const existingConfig = { ...defaultTemplate, ...overrides };
        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockImplementation((path) => JSON.stringify(
          path.includes('config.json') && !path.includes('example') ? existingConfig : defaultTemplate
        ));
        ConfigModule = require('../configModule');
        return ConfigModule.getConfig();
      };

      test('replaces a hand-edited minimum length that is not a number', () => {
        expect(loadWith({ arrBridgeMinTvMinutes: 'ten' }).arrBridgeMinTvMinutes).toBe(10);
      });

      test('replaces a category that could become a path with the defaults', () => {
        expect(loadWith({ arrBridgeCategories: [{ name: '../x' }] }).arrBridgeCategories).toEqual([
          { name: 'tv', subfolder: null },
          { name: 'movies', subfolder: null },
        ]);
      });

      test('warns and saves when a value is corrected', () => {
        loadWith({ arrBridgeStagingRetentionDays: 0 });

        expect(logger.warn).toHaveBeenCalledWith(
          { key: 'arrBridgeStagingRetentionDays', previous: 0, replacement: 7 },
          'Corrected an invalid Sonarr/Radarr bridge setting'
        );
        expect(fs.writeFileSync).toHaveBeenCalled();
      });

      test('does not save when the values are already valid', () => {
        loadWith({ arrBridgeEnabled: true, arrBridgeCategories: [{ name: 'tv', subfolder: null }] });

        expect(logger.warn).not.toHaveBeenCalled();
        expect(fs.writeFileSync).not.toHaveBeenCalled();
      });
    });

    describe('log level setting on load', () => {
      const loadWith = (overrides) => {
        const existingConfig = { ...defaultTemplate, ...overrides };
        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockImplementation((path) => JSON.stringify(
          path.includes('config.json') && !path.includes('example') ? existingConfig : defaultTemplate
        ));
        ConfigModule = require('../configModule');
        return ConfigModule.getConfig();
      };

      test('lowercases a hand-edited level', () => {
        expect(loadWith({ logLevel: 'DEBUG' }).logLevel).toBe('debug');
      });

      test.each(['verbose', 'trace', 42])('clears the unsupported value %p', (value) => {
        expect(loadWith({ logLevel: value }).logLevel).toBe('');
      });

      test('keeps a supported value unchanged', () => {
        expect(loadWith({ logLevel: 'warn' }).logLevel).toBe('warn');
      });

      test('warns and saves when the value is cleared', () => {
        loadWith({ logLevel: 'verbose' });

        expect(logger.warn).toHaveBeenCalledWith(
          { key: 'logLevel', previous: 'verbose', replacement: '' },
          'Cleared an invalid log level setting'
        );
        expect(fs.writeFileSync).toHaveBeenCalled();
      });
    });

    test('leaves malformed schedules for correction instead of normalizing them on load', () => {
      const expression = '0,1e1 2 * * 0';
      const existingConfig = { ...defaultTemplate, channelDownloadFrequency: expression };
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => JSON.stringify(
        path.includes('config.json') ? existingConfig : defaultTemplate
      ));

      ConfigModule = require('../configModule');

      expect(ConfigModule.getConfig().channelDownloadFrequency).toBe(expression);
    });

    test('should convert plexPort to string if it is a number', () => {
      // Arrange
      const configWithNumberPort = {
        ...defaultTemplate,
        plexPort: 32400
      };

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(configWithNumberPort);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.plexPort).toBe('32400');
      expect(typeof config.plexPort).toBe('string');
      expect(logger.info).toHaveBeenCalledWith('Converted plexPort to string type');
    });

    test('should migrate legacy discordWebhookUrl to appriseUrls with discord:// format', () => {
      // Arrange
      const legacyConfig = {
        ...defaultTemplate,
        discordWebhookUrl: 'https://discord.com/api/webhooks/1234567890/abcdefghijklmnop'
      };

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(legacyConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.discordWebhookUrl).toBeUndefined();
      expect(config.appriseUrls).toEqual([
        {
          url: 'discord://1234567890/abcdefghijklmnop',
          name: 'Discord',
          richFormatting: true
        }
      ]);
      expect(logger.info).toHaveBeenCalledWith('Converted Discord webhook URL to Apprise format');
      expect(logger.info).toHaveBeenCalledWith('Migrated discordWebhookUrl to appriseUrls array');
    });

    test('should migrate discordapp.com webhook URL to discord:// format', () => {
      // Arrange
      const legacyConfig = {
        ...defaultTemplate,
        discordWebhookUrl: 'https://discordapp.com/api/webhooks/9876543210/zyxwvutsrqponmlk'
      };

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(legacyConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.discordWebhookUrl).toBeUndefined();
      expect(config.appriseUrls[0].url).toBe('discord://9876543210/zyxwvutsrqponmlk');
    });

    test('should not duplicate Discord webhook if already in appriseUrls', () => {
      // Arrange - user already has the webhook in appriseUrls but old field still exists
      const legacyConfig = {
        ...defaultTemplate,
        discordWebhookUrl: 'https://discord.com/api/webhooks/1234567890/abcdefghijklmnop',
        appriseUrls: [
          { url: 'discord://1234567890/abcdefghijklmnop', name: 'My Discord', richFormatting: true }
        ]
      };

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(legacyConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.discordWebhookUrl).toBeUndefined();
      // Should only have one entry, not duplicated
      expect(config.appriseUrls.length).toBe(1);
      expect(config.appriseUrls[0].url).toBe('discord://1234567890/abcdefghijklmnop');
    });

    test('should migrate string appriseUrls to object format with richFormatting', () => {
      // Arrange - old format where appriseUrls were just strings
      const legacyConfig = {
        ...defaultTemplate,
        appriseUrls: [
          'discord://1234567890/token123',
          'tgram://bottoken/chatid'
        ]
      };

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(legacyConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.appriseUrls.length).toBe(2);
      // Each should now be an object with url, name, and richFormatting
      expect(config.appriseUrls[0]).toEqual({
        url: 'discord://1234567890/token123',
        name: 'Discord',
        richFormatting: true
      });
      expect(config.appriseUrls[1]).toEqual({
        url: 'tgram://bottoken/chatid',
        name: 'Telegram',
        richFormatting: true
      });
    });

    test('should add richFormatting field to existing object appriseUrls missing it', () => {
      // Arrange - objects without richFormatting field
      const legacyConfig = {
        ...defaultTemplate,
        appriseUrls: [
          { url: 'discord://1234567890/token123', name: 'My Discord' }
        ]
      };

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(legacyConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.appriseUrls[0].richFormatting).toBe(true);
      expect(config.appriseUrls[0].name).toBe('My Discord'); // Should preserve existing name
    });

    test('should clean up old notificationService field', () => {
      // Arrange - old format with notificationService field
      const legacyConfig = {
        ...defaultTemplate,
        notificationService: 'discord',
        discordWebhookUrl: 'https://discord.com/api/webhooks/1234567890/token'
      };

      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(legacyConfig);
        }
        return JSON.stringify(defaultTemplate);
      });

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.notificationService).toBeUndefined();
      expect(config.discordWebhookUrl).toBeUndefined();
    });

    test('should set up file watcher for config changes', () => {
      // Arrange
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(fs.watch).toHaveBeenCalledWith(
        expect.stringContaining('config.json'),
        expect.any(Function)
      );
    });

    test('should apply PLEX_URL from environment when creating new config', () => {
      // Arrange
      process.env.PLEX_URL = 'http://plex.example.com:32400';
      fs.existsSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) return false;
        return true;
      });
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const savedConfig = JSON.parse(fs.writeFileSync.mock.calls[0][1]);
      expect(savedConfig.plexUrl).toBe('http://plex.example.com:32400');
      expect(logger.info).toHaveBeenCalledWith(
        { plexUrl: 'http://plex.example.com:32400' },
        'Applied PLEX_URL from environment'
      );
    });
  });

  describe('a new install', () => {
    const templateWithFolder = { ...defaultTemplate, defaultSubfolder: '' };

    const loadWithMissingConfig = (readdirImpl) => {
      fs.readdirSync = jest.fn(readdirImpl);
      fs.existsSync.mockImplementation((p) => !(p.includes('config.json') && !p.includes('example')));
      fs.readFileSync.mockReturnValue(JSON.stringify(templateWithFolder));
      return require('../configModule');
    };
    const withEntries = (entries) => () => entries;
    const failWith = (code) => () => {
      throw Object.assign(new Error(code), { code });
    };

    test('saves into the Videos folder when the downloads folder is empty', () => {
      expect(loadWithMissingConfig(withEntries([])).getConfig().defaultSubfolder).toBe('Videos');
    });

    test('saves the Videos folder choice to config.json', () => {
      loadWithMissingConfig(withEntries([]));
      const lastWrite = fs.writeFileSync.mock.calls[fs.writeFileSync.mock.calls.length - 1];
      expect(JSON.parse(lastWrite[1]).defaultSubfolder).toBe('Videos');
    });

    test('creates the Videos folder', () => {
      loadWithMissingConfig(withEntries([]));
      expect(fs.mkdirSync).toHaveBeenCalledWith(
        require('path').join('/usr/src/app/data', '__Videos'),
        { recursive: true }
      );
    });

    test('treats a downloads folder with only __ folders and hidden entries as empty', () => {
      const config = loadWithMissingConfig(withEntries(['__Kids', '.youtarr_tmp'])).getConfig();
      expect(config.defaultSubfolder).toBe('Videos');
    });

    test.each(['lost+found', '#recycle', '@eaDir', '.@__thumb'])(
      'treats a downloads folder holding only %s, which a disk or a NAS creates on its own, as empty',
      (entry) => {
        expect(loadWithMissingConfig(withEntries([entry])).getConfig().defaultSubfolder).toBe('Videos');
      }
    );

    test('treats a downloads folder holding all four disk and NAS entries as empty', () => {
      const entries = ['lost+found', '#recycle', '@eaDir', '.@__thumb', '__Kids', '.youtarr_tmp'];
      expect(loadWithMissingConfig(withEntries(entries)).getConfig().defaultSubfolder).toBe('Videos');
    });

    test.each(['Some Channel', 'poster.jpg', 'channel.m3u', 'recycle'])(
      'keeps the main folder when the downloads folder also holds %s',
      (entry) => {
        const config = loadWithMissingConfig(withEntries(['lost+found', '@eaDir', entry])).getConfig();
        expect(config.defaultSubfolder).toBe('');
      }
    );

    test.each(['', 'Kids'])(
      'never changes a saved defaultSubfolder of "%s", even over a downloads folder holding only disk and NAS entries',
      (saved) => {
        fs.readdirSync = jest.fn().mockReturnValue(['lost+found', '#recycle', '@eaDir', '.@__thumb']);
        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockImplementation((p) => JSON.stringify(
          p.includes('config.json') && !p.includes('example') ? { ...templateWithFolder, defaultSubfolder: saved } : templateWithFolder
        ));
        expect(require('../configModule').getConfig().defaultSubfolder).toBe(saved);
        expect(fs.mkdirSync).not.toHaveBeenCalledWith(expect.stringContaining('__Videos'), expect.anything());
      }
    );

    test('keeps the main folder when the downloads folder already holds channel folders', () => {
      const config = loadWithMissingConfig(withEntries(['Some Channel', '__Kids', '.youtarr_tmp'])).getConfig();
      expect(config.defaultSubfolder).toBe('');
    });

    test('does not create a Videos folder over an existing library', () => {
      loadWithMissingConfig(withEntries(['Some Channel']));
      expect(fs.mkdirSync).not.toHaveBeenCalledWith(expect.stringContaining('__Videos'), expect.anything());
    });

    test('treats a missing downloads folder as empty', () => {
      expect(loadWithMissingConfig(failWith('ENOENT')).getConfig().defaultSubfolder).toBe('Videos');
    });

    test('keeps the main folder when the downloads folder cannot be read', () => {
      expect(loadWithMissingConfig(failWith('EACCES')).getConfig().defaultSubfolder).toBe('');
    });

    test('still chooses Videos and warns when the folder cannot be created', () => {
      fs.mkdirSync = jest.fn(() => {
        throw new Error('read-only');
      });
      fs.readdirSync = jest.fn(withEntries([]));
      fs.existsSync.mockImplementation((p) => !(p.includes('config.json') && !p.includes('example')));
      fs.readFileSync.mockReturnValue(JSON.stringify(templateWithFolder));
      const config = require('../configModule').getConfig();
      expect(config.defaultSubfolder).toBe('Videos');
      expect(logger.warn).toHaveBeenCalled();
    });

    test('leaves an existing config on its saved value and never looks at the downloads folder', () => {
      fs.readdirSync = jest.fn().mockReturnValue([]);
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockImplementation((p) => JSON.stringify(
        p.includes('config.json') && !p.includes('example') ? defaultTemplate : templateWithFolder
      ));
      expect(require('../configModule').getConfig().defaultSubfolder).toBe('');
      expect(fs.readdirSync).not.toHaveBeenCalled();
    });
  });

  describe('Platform Detection', () => {
    test('should detect platform deployment when DATA_PATH is set', () => {
      // Arrange
      process.env.DATA_PATH = '/custom/data/path';
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(ConfigModule.isPlatformDeployment()).toBe(true);
    });

    test('should not detect platform deployment when DATA_PATH is not set', () => {
      // Arrange
      delete process.env.DATA_PATH;
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(ConfigModule.isPlatformDeployment()).toBe(false);
    });

    test('should detect Elfhosted platform when PLATFORM=elfhosted', () => {
      // Arrange
      process.env.PLATFORM = 'elfhosted';
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(ConfigModule.isElfhostedPlatform()).toBe(true);
    });

    test('should override temp download settings for Elfhosted platform', () => {
      // Arrange
      process.env.PLATFORM = 'ELFHOSTED'; // Test case-insensitive
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      const config = ConfigModule.getConfig();
      expect(config.useTmpForDownloads).toBe(true);
      expect(config.tmpFilePath).toBe('/app/config/temp_downloads');
    });

    test('should create platform directories when DATA_PATH is set', () => {
      // Arrange
      process.env.DATA_PATH = '/custom/data';
      fs.existsSync.mockImplementation((path) => {
        // Config file exists, but directories do not
        if (path.includes('config.json') && !path.includes('example')) return true;
        if (path.includes('config.example.json')) return true;
        return false;
      });
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(fs.mkdirSync).toHaveBeenCalledWith(
        expect.stringContaining('config/images'),
        { recursive: true }
      );
    });

    test('should create Elfhosted temp download directory', () => {
      // Arrange
      process.env.PLATFORM = 'elfhosted';
      process.env.DATA_PATH = '/custom/data';
      fs.existsSync.mockImplementation((path) => {
        // Config file exists, but directories do not
        if (path.includes('config.json') && !path.includes('example')) return true;
        if (path.includes('config.example.json')) return true;
        return false;
      });
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(fs.mkdirSync).toHaveBeenCalledWith(
        '/app/config/temp_downloads',
        { recursive: true }
      );
    });
  });

  describe('Configuration Management', () => {
    beforeEach(() => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
    });

    test('should return current config with getConfig()', () => {
      // Arrange
      ConfigModule = require('../configModule');

      // Act
      const config = ConfigModule.getConfig();

      // Assert
      expect(config).toHaveProperty('uuid');
      expect(config).toHaveProperty('plexUrl');
      expect(config).toHaveProperty('channelDownloadFrequency');
    });

    test('should update config and emit change event', (done) => {
      // Arrange
      ConfigModule = require('../configModule');
      const newConfig = { ...defaultTemplate, plexUrl: 'http://new-plex:32400' };

      ConfigModule.on('change', () => {
        // Assert
        expect(ConfigModule.getConfig().plexUrl).toBe('http://new-plex:32400');
        expect(fs.writeFileSync).toHaveBeenCalled();
        done();
      });

      // Act
      ConfigModule.updateConfig(newConfig);
    });

    test('should filter deprecated fields when saving config', () => {
      // Arrange
      ConfigModule = require('../configModule');
      const configWithDeprecated = {
        ...defaultTemplate,
        youtubeOutputDirectory: '/old/path',
        envAuthApplied: true
      };

      // Act
      ConfigModule.updateConfig(configWithDeprecated);

      // Assert
      const savedConfig = JSON.parse(fs.writeFileSync.mock.calls[fs.writeFileSync.mock.calls.length - 1][1]);
      expect(savedConfig.youtubeOutputDirectory).toBeUndefined();
      expect(savedConfig.envAuthApplied).toBeUndefined();
    });

    test('should not save Elfhosted temp download overrides to config file', () => {
      // Arrange
      process.env.PLATFORM = 'elfhosted';
      ConfigModule = require('../configModule');

      // Act
      ConfigModule.saveConfig();

      // Assert
      const savedConfig = JSON.parse(fs.writeFileSync.mock.calls[fs.writeFileSync.mock.calls.length - 1][1]);
      expect(savedConfig.useTmpForDownloads).toBeUndefined();
      expect(savedConfig.tmpFilePath).toBeUndefined();
    });

    test('should create config.json with mode 0o640 and tighten permissions', () => {
      // Arrange
      fs.existsSync.mockImplementation((filePath) => {
        if (filePath.includes('config.json') && !filePath.includes('example')) return false;
        if (filePath.includes('config.example.json')) return true;
        return true;
      });
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.stringContaining('config.json'),
        expect.any(String),
        { mode: 0o640 }
      );
      expect(fs.chmodSync).toHaveBeenCalledWith(
        expect.stringContaining('config.json'),
        0o640
      );
    });

    test('saveConfig writes with mode 0o640 and chmods the file', () => {
      // Arrange
      ConfigModule = require('../configModule');
      fs.writeFileSync.mockClear();
      fs.chmodSync.mockClear();

      // Act
      ConfigModule.saveConfig();

      // Assert
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.stringContaining('config.json'),
        expect.any(String),
        { mode: 0o640 }
      );
      expect(fs.chmodSync).toHaveBeenCalledWith(
        expect.stringContaining('config.json'),
        0o640
      );
    });

    test('saveConfig does not throw if chmod fails (EPERM on legacy-owned file)', () => {
      // Arrange
      ConfigModule = require('../configModule');
      const chmodError = Object.assign(new Error('chmod EPERM'), { code: 'EPERM' });
      fs.chmodSync.mockImplementationOnce(() => {
        throw chmodError;
      });

      // Act + Assert
      expect(() => ConfigModule.saveConfig()).not.toThrow();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ err: chmodError, configPath: expect.stringContaining('config.json') }),
        expect.stringContaining('Could not tighten config.json permissions')
      );
    });
  });

  describe('File Operations', () => {
    test('should use config.example.json from mounted volume if it exists', () => {
      // Arrange
      fs.existsSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) return false;
        if (path.includes('config/config.example.json')) return true;
        return false;
      });
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ path: expect.stringContaining('config/config.example.json') }),
        'Using config.example.json from mounted volume'
      );
    });

    test('should fall back to image template if mounted volume does not have config.example.json', () => {
      // Arrange
      fs.existsSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) return false;
        // The template path is relative to __dirname (server/modules)
        if (path.includes('server/config.example.json')) return true;
        return false;
      });
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      // Act
      ConfigModule = require('../configModule');

      // Assert
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ path: expect.stringContaining('server/config.example.json') }),
        'Using config.example.json from image template'
      );
    });

    test('should throw error if config.example.json is not found anywhere', () => {
      // Arrange
      fs.existsSync.mockReturnValue(false);

      // Act & Assert
      expect(() => {
        ConfigModule = require('../configModule');
      }).toThrow('config.example.json not found');
    });

    test('should watch config file for external changes', (done) => {
      // Arrange
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      let watchCallback;
      fs.watch.mockImplementation((path, callback) => {
        watchCallback = callback;
        return { close: jest.fn(), on: jest.fn() };
      });

      ConfigModule = require('../configModule');

      const modifiedConfig = { ...defaultTemplate, plexUrl: 'http://external-change:32400' };
      fs.readFileSync.mockReturnValue(JSON.stringify(modifiedConfig));

      ConfigModule.on('change', () => {
        // Assert
        expect(ConfigModule.getConfig().plexUrl).toBe('http://external-change:32400');
        done();
      });

      // Act - simulate external file change
      watchCallback('change');
      // Trigger debounce timer
      jest.runAllTimers();
    });

    test('clears an invalid storage limit from a hand edit picked up while running', (done) => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
      let watchCallback;
      fs.watch.mockImplementation((path, callback) => {
        watchCallback = callback;
        return { close: jest.fn(), on: jest.fn() };
      });
      ConfigModule = require('../configModule');
      fs.readFileSync.mockReturnValue(JSON.stringify({ ...defaultTemplate, downloadPauseUsageLimit: 'lots' }));

      ConfigModule.on('change', () => {
        expect(ConfigModule.getConfig().downloadPauseUsageLimit).toBe('');
        done();
      });

      watchCallback('change');
      jest.runAllTimers();
    });

    test('clears an invalid log level from a hand edit picked up while running', (done) => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
      let watchCallback;
      fs.watch.mockImplementation((path, callback) => {
        watchCallback = callback;
        return { close: jest.fn(), on: jest.fn() };
      });
      ConfigModule = require('../configModule');
      fs.readFileSync.mockReturnValue(JSON.stringify({ ...defaultTemplate, logLevel: 'Verbose' }));

      ConfigModule.on('change', () => {
        expect(ConfigModule.getConfig().logLevel).toBe('');
        done();
      });

      watchCallback('change');
      jest.runAllTimers();
    });

    test('corrects a Sonarr/Radarr bridge setting from a hand edit picked up while running', (done) => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
      let watchCallback;
      fs.watch.mockImplementation((path, callback) => {
        watchCallback = callback;
        return { close: jest.fn(), on: jest.fn() };
      });
      ConfigModule = require('../configModule');
      fs.readFileSync.mockReturnValue(JSON.stringify({ ...defaultTemplate, arrBridgeStagingRetentionDays: 0 }));

      ConfigModule.on('change', () => {
        expect(ConfigModule.getConfig().arrBridgeStagingRetentionDays).toBe(7);
        done();
      });

      watchCallback('change');
      jest.runAllTimers();
    });

    test('should stop watching config when stopWatchingConfig is called', () => {
      // Arrange
      const mockWatcher = { close: jest.fn(), on: jest.fn() };
      fs.watch.mockReturnValue(mockWatcher);
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      ConfigModule = require('../configModule');

      // Act
      ConfigModule.stopWatchingConfig();

      // Assert
      expect(mockWatcher.close).toHaveBeenCalled();
    });

    test('should ignore file watcher events triggered by own saves', () => {
      // Arrange
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      let watchCallback;
      fs.watch.mockImplementation((path, callback) => {
        watchCallback = callback;
        return { close: jest.fn(), on: jest.fn() };
      });

      ConfigModule = require('../configModule');
      const changeListener = jest.fn();
      ConfigModule.on('change', changeListener);

      const initialCallCount = changeListener.mock.calls.length;

      // Act - save config, which sets isSaving flag
      ConfigModule.saveConfig();

      // Simulate file watcher firing during save
      watchCallback('change');
      jest.runAllTimers();

      // Assert - change event should not fire for self-triggered saves
      expect(changeListener.mock.calls.length).toBe(initialCallCount);
    });

    test('should skip processing if file content has not changed', () => {
      // Arrange
      fs.existsSync.mockReturnValue(true);
      const configContent = JSON.stringify(defaultTemplate);
      fs.readFileSync.mockReturnValue(configContent);

      let watchCallback;
      fs.watch.mockImplementation((path, callback) => {
        watchCallback = callback;
        return { close: jest.fn(), on: jest.fn() };
      });

      ConfigModule = require('../configModule');
      const changeListener = jest.fn();
      ConfigModule.on('change', changeListener);

      // Act - trigger watcher with same content
      watchCallback('change');
      jest.runAllTimers();

      // Assert - should not emit change event for identical content
      expect(changeListener).not.toHaveBeenCalled();
    });
  });

  describe('Config Watcher Unavailable', () => {
    const makeWatchError = (code) => Object.assign(new Error(`${code}: watch failed`), { code });

    beforeEach(() => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
    });

    test('loads config when the watcher cannot be created', () => {
      fs.watch.mockImplementation(() => {
        throw makeWatchError('EMFILE');
      });

      ConfigModule = require('../configModule');

      expect(ConfigModule.getConfig().plexPort).toBe('32400');
    });

    test('warns with the instance limit fix and docs link on EMFILE', () => {
      const error = makeWatchError('EMFILE');
      fs.watch.mockImplementation(() => {
        throw error;
      });

      ConfigModule = require('../configModule');

      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ err: error }),
        expect.stringMatching(/sysctl -w fs\.inotify\.max_user_instances=512.*troubleshooting\/#config-file-watcher-limit/)
      );
    });

    test('warns with the watch limit fix on ENOSPC', () => {
      fs.watch.mockImplementation(() => {
        throw makeWatchError('ENOSPC');
      });

      ConfigModule = require('../configModule');

      expect(logger.warn).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('fs.inotify.max_user_watches')
      );
    });

    test('stopWatchingConfig does not throw when the watcher never started', () => {
      fs.watch.mockImplementation(() => {
        throw makeWatchError('EMFILE');
      });
      ConfigModule = require('../configModule');

      expect(() => ConfigModule.stopWatchingConfig()).not.toThrow();
    });

    test('saveConfig still writes the file when the watcher never started', () => {
      fs.watch.mockImplementation(() => {
        throw makeWatchError('EMFILE');
      });
      ConfigModule = require('../configModule');
      fs.writeFileSync.mockClear();

      ConfigModule.saveConfig();

      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.stringContaining('config.json'),
        expect.any(String),
        expect.anything()
      );
    });

    test('closes the watcher and warns when it emits an error after starting', () => {
      const EventEmitter = require('events');
      const watcher = new EventEmitter();
      watcher.close = jest.fn();
      fs.watch.mockReturnValue(watcher);
      ConfigModule = require('../configModule');
      const error = makeWatchError('EMFILE');

      watcher.emit('error', error);

      expect(watcher.close).toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ err: error }),
        expect.stringContaining('Cannot watch config.json')
      );
    });
  });

  describe('Deep Merge Logic', () => {
    beforeEach(() => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
      ConfigModule = require('../configModule');
    });

    test('should add missing fields from template', () => {
      // Arrange
      const template = { a: 1, b: 2, c: 3 };
      const existing = { a: 10 };

      // Act
      const result = ConfigModule.deepMerge(template, existing);

      // Assert
      expect(result.merged).toEqual({ a: 10, b: 2, c: 3 });
      expect(result.fieldsAdded).toEqual(['b', 'c']);
    });

    test('should preserve existing values', () => {
      // Arrange
      const template = { a: 1, b: 2 };
      const existing = { a: 100, b: 200 };

      // Act
      const result = ConfigModule.deepMerge(template, existing);

      // Assert
      expect(result.merged).toEqual({ a: 100, b: 200 });
      expect(result.fieldsAdded).toEqual([]);
    });

    test('should recursively merge nested objects', () => {
      // Arrange
      const template = {
        outer: {
          inner1: 'value1',
          inner2: 'value2'
        }
      };
      const existing = {
        outer: {
          inner1: 'existing1'
        }
      };

      // Act
      const result = ConfigModule.deepMerge(template, existing);

      // Assert
      expect(result.merged.outer.inner1).toBe('existing1');
      expect(result.merged.outer.inner2).toBe('value2');
      expect(result.fieldsAdded).toEqual(['outer.inner2']);
    });

    test('should fix type mismatches by using template value', () => {
      // Arrange
      const template = {
        shouldBeObject: {
          nested: 'value'
        }
      };
      const existing = {
        shouldBeObject: 'string-instead-of-object'
      };

      // Act
      const result = ConfigModule.deepMerge(template, existing);

      // Assert
      expect(result.merged.shouldBeObject).toEqual({ nested: 'value' });
      expect(result.fieldsAdded).toEqual(['shouldBeObject']);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          field: 'shouldBeObject',
          expectedType: 'object'
        }),
        expect.stringContaining('incorrect type')
      );
    });

    test('should preserve extra user fields not in template', () => {
      // Arrange
      const template = { a: 1 };
      const existing = { a: 10, extraField: 'custom' };

      // Act
      const result = ConfigModule.deepMerge(template, existing);

      // Assert
      expect(result.merged.extraField).toBe('custom');
      expect(result.merged.a).toBe(10);
    });

    test('should skip comment keys', () => {
      // Arrange
      const template = { a: 1, '//comment': 'This is a comment' };
      const existing = {};

      // Act
      const result = ConfigModule.deepMerge(template, existing);

      // Assert
      expect(result.merged['//comment']).toBeUndefined();
      expect(result.merged.a).toBe(1);
    });

    test('should handle arrays as primitive values', () => {
      // Arrange
      const template = { categories: ['sponsor', 'intro'] };
      const existing = { categories: ['sponsor', 'outro', 'selfpromo'] };

      // Act
      const result = ConfigModule.deepMerge(template, existing);

      // Assert
      expect(result.merged.categories).toEqual(['sponsor', 'outro', 'selfpromo']);
    });
  });

  describe('Cookie Management', () => {
    beforeEach(() => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
      ConfigModule = require('../configModule');
    });

    test('uses an external source without an upload and still honors the cookie toggle', () => {
      process.env.YOUTARR_COOKIES_FILE = '/external/cookies.txt';
      ConfigModule.config.cookiesEnabled = true;
      ConfigModule.config.customCookiesUploaded = false;
      expect(ConfigModule.getCookiesPath()).toBe('/external/cookies.txt');
      expect(ConfigModule.config.customCookiesUploaded).toBe(false);
      ConfigModule.config.cookiesEnabled = false;
      expect(ConfigModule.getCookiesPath()).toBeNull();
    });

    test('restores uploaded cookies when the external source is unset', () => {
      ConfigModule.config.cookiesEnabled = true;
      ConfigModule.config.customCookiesUploaded = true;
      const uploadedPath = ConfigModule.getCookiesPath();
      process.env.YOUTARR_COOKIES_FILE = '/external/cookies.txt';
      expect(ConfigModule.getCookiesPath()).toBe('/external/cookies.txt');
      delete process.env.YOUTARR_COOKIES_FILE;
      expect(ConfigModule.getCookiesPath()).toBe(uploadedPath);
    });

    test('should return null for cookies path when cookies are disabled', () => {
      // Arrange
      ConfigModule.config.cookiesEnabled = false;

      // Act
      const cookiesPath = ConfigModule.getCookiesPath();

      // Assert
      expect(cookiesPath).toBeNull();
    });

    test('should return null for cookies path when custom cookies not uploaded', () => {
      // Arrange
      ConfigModule.config.cookiesEnabled = true;
      ConfigModule.config.customCookiesUploaded = false;

      // Act
      const cookiesPath = ConfigModule.getCookiesPath();

      // Assert
      expect(cookiesPath).toBeNull();
    });

    test('should return cookies path when enabled and uploaded', () => {
      // Arrange
      ConfigModule.config.cookiesEnabled = true;
      ConfigModule.config.customCookiesUploaded = true;
      fs.existsSync.mockReturnValue(true);

      // Act
      const cookiesPath = ConfigModule.getCookiesPath();

      // Assert
      expect(cookiesPath).toContain('cookies.user.txt');
    });

    test('should return null and warn if cookies enabled but file missing', () => {
      // Arrange
      ConfigModule.config.cookiesEnabled = true;
      ConfigModule.config.customCookiesUploaded = true;
      fs.existsSync.mockReturnValue(false);

      // Act
      const cookiesPath = ConfigModule.getCookiesPath();

      // Assert
      expect(cookiesPath).toBeNull();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ cookiePath: expect.stringContaining('cookies.user.txt') }),
        expect.stringContaining('Cookie file not found')
      );
    });

    test('should return correct cookies status', () => {
      // Arrange
      ConfigModule.config.cookiesEnabled = true;
      ConfigModule.config.customCookiesUploaded = true;
      fs.existsSync.mockReturnValue(true);

      // Act
      const status = ConfigModule.getCookiesStatus();

      // Assert
      expect(status).toEqual({
        cookiesEnabled: true,
        customCookiesUploaded: true,
        customFileExists: true
      });
    });

    test('should write custom cookies file with correct permissions', () => {
      // Arrange
      const buffer = Buffer.from('cookie data');
      const changeListener = jest.fn();
      ConfigModule.on('change', changeListener);

      // Act
      const filePath = ConfigModule.writeCustomCookiesFile(buffer);

      // Assert
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.stringMatching(/cookies\.user\.txt\.\d+\.test-uuid-1234\.tmp$/),
        buffer,
        { mode: 0o600, flag: 'wx' }
      );
      expect(ConfigModule.config.customCookiesUploaded).toBe(true);
      expect(ConfigModule.config.cookiesEnabled).toBe(true);
      expect(filePath).toContain('cookies.user.txt');
      expect(changeListener).toHaveBeenCalled();
    });

    test('should move the written upload over the cookies file in one rename', () => {
      const filePath = ConfigModule.writeCustomCookiesFile(Buffer.from('cookie data'));

      expect(fs.renameSync).toHaveBeenCalledWith(
        expect.stringMatching(/cookies\.user\.txt\.\d+\.test-uuid-1234\.tmp$/),
        filePath
      );
    });

    test('should remove the temp file and keep the previous upload when the rename fails', () => {
      ConfigModule.config.customCookiesUploaded = false;
      const renameError = new Error('EXDEV');
      fs.renameSync.mockImplementationOnce(() => { throw renameError; });

      expect(() => ConfigModule.writeCustomCookiesFile(Buffer.from('cookie data'))).toThrow(renameError);
      expect(fs.unlinkSync).toHaveBeenCalledWith(
        expect.stringMatching(/cookies\.user\.txt\.\d+\.test-uuid-1234\.tmp$/)
      );
      expect(fs.unlinkSync).not.toHaveBeenCalledWith(expect.stringMatching(/cookies\.user\.txt$/));
      expect(ConfigModule.config.customCookiesUploaded).toBe(false);
    });

    test('should rethrow a failed write without marking cookies uploaded', () => {
      ConfigModule.config.customCookiesUploaded = false;
      const writeError = new Error('ENOSPC');
      fs.writeFileSync.mockImplementationOnce(() => { throw writeError; });
      fs.unlinkSync.mockImplementationOnce(() => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); });

      expect(() => ConfigModule.writeCustomCookiesFile(Buffer.from('cookie data'))).toThrow(writeError);
      expect(fs.renameSync).not.toHaveBeenCalled();
      expect(ConfigModule.config.customCookiesUploaded).toBe(false);
    });

    test('should hand yt-dlp the path that runs copy from', () => {
      const uploadedCookies = require('../uploadedCookies');
      ConfigModule.config.cookiesEnabled = true;
      ConfigModule.config.customCookiesUploaded = true;
      fs.existsSync.mockReturnValue(true);

      expect(ConfigModule.getCookiesPath()).toBe(uploadedCookies.getPath());
    });

    test('should delete custom cookies file', () => {
      // Arrange
      fs.existsSync.mockReturnValue(true);
      const changeListener = jest.fn();
      ConfigModule.on('change', changeListener);

      // Act
      const result = ConfigModule.deleteCustomCookiesFile();

      // Assert
      expect(fs.unlinkSync).toHaveBeenCalledWith(
        expect.stringContaining('cookies.user.txt')
      );
      expect(ConfigModule.config.customCookiesUploaded).toBe(false);
      expect(result).toBe(true);
      expect(changeListener).toHaveBeenCalled();
    });

    test('should handle deleting non-existent cookies file', () => {
      // Arrange
      fs.existsSync.mockReturnValue(false);

      // Act
      const result = ConfigModule.deleteCustomCookiesFile();

      // Assert
      expect(fs.unlinkSync).not.toHaveBeenCalled();
      expect(result).toBe(true);
    });
  });

  describe('Storage Management', () => {
    beforeEach(() => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
    });

    test('should get storage status successfully', async () => {
      // Arrange
      const mockExecFile = jest.fn().mockResolvedValue({
        stdout: 'Filesystem     1B-blocks      Used Available Use% Mounted on\n/dev/sda1     1000000000 400000000 600000000  40% /data'
      });
      util.promisify.mockReturnValue(mockExecFile);

      ConfigModule = require('../configModule');

      // Act
      const status = await ConfigModule.getStorageStatus();

      // Assert
      expect(status).toEqual({
        total: 1000000000,
        used: 400000000,
        available: 600000000,
        percentUsed: 40,
        percentFree: 60,
        totalGB: '0.9',
        usedGB: '0.4',
        availableGB: '0.6'
      });
      expect(mockExecFile).toHaveBeenCalledWith('df', ['-B', '1', '/usr/src/app/data']);
    });

    test('should use DATA_PATH environment variable for storage check', async () => {
      // Arrange
      process.env.DATA_PATH = '/custom/data/path';
      const mockExecFile = jest.fn().mockResolvedValue({
        stdout: 'Filesystem     1B-blocks      Used Available Use% Mounted on\n/dev/sda1     1000000000 400000000 600000000  40% /data'
      });
      util.promisify.mockReturnValue(mockExecFile);

      ConfigModule = require('../configModule');

      // Act
      await ConfigModule.getStorageStatus();

      // Assert
      expect(mockExecFile).toHaveBeenCalledWith('df', ['-B', '1', '/custom/data/path']);
    });

    test('should return null on storage check error', async () => {
      // Arrange
      const mockExecFile = jest.fn().mockRejectedValue(new Error('df command failed'));
      util.promisify.mockReturnValue(mockExecFile);

      ConfigModule = require('../configModule');

      // Act
      const status = await ConfigModule.getStorageStatus();

      // Assert
      expect(status).toBeNull();
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error) }),
        'Error getting storage status'
      );
    });

    test('should convert storage threshold from MB to bytes', () => {
      // Arrange
      ConfigModule = require('../configModule');

      // Act
      const bytes = ConfigModule.convertStorageThresholdToBytes('500MB');

      // Assert
      expect(bytes).toBe(500 * 1024 * 1024);
    });

    test('should convert storage threshold from GB to bytes', () => {
      // Arrange
      ConfigModule = require('../configModule');

      // Act
      const bytes = ConfigModule.convertStorageThresholdToBytes('2GB');

      // Assert
      expect(bytes).toBe(2 * 1024 * 1024 * 1024);
    });

    test('should convert storage threshold from TB to bytes', () => {
      ConfigModule = require('../configModule');

      const bytes = ConfigModule.convertStorageThresholdToBytes('3TB');

      expect(bytes).toBe(3 * 1024 ** 4);
    });

    test('should return null for invalid threshold format', () => {
      // Arrange
      ConfigModule = require('../configModule');

      // Act
      const bytes = ConfigModule.convertStorageThresholdToBytes('invalid');

      // Assert
      expect(bytes).toBeNull();
      expect(logger.warn).toHaveBeenCalledWith(
        { threshold: 'invalid' },
        'Invalid storage threshold format'
      );
    });

    test('should return null for null threshold', () => {
      // Arrange
      ConfigModule = require('../configModule');

      // Act
      const bytes = ConfigModule.convertStorageThresholdToBytes(null);

      // Assert
      expect(bytes).toBeNull();
    });
  });

  describe('Path Resolution', () => {
    test('should return platform image path when DATA_PATH is set', () => {
      // Arrange
      process.env.DATA_PATH = '/custom/data';
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      ConfigModule = require('../configModule');

      // Act
      const imagePath = ConfigModule.getImagePath();

      // Assert
      expect(imagePath).toContain('config/images');
    });

    test('should return standard image path when DATA_PATH is not set', () => {
      // Arrange
      delete process.env.DATA_PATH;
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      ConfigModule = require('../configModule');

      // Act
      const imagePath = ConfigModule.getImagePath();

      // Assert
      expect(imagePath).toContain('server/images');
      expect(imagePath).not.toContain('config/images');
    });

    test('should return platform jobs path when DATA_PATH is set', () => {
      // Arrange
      process.env.DATA_PATH = '/custom/data';
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      ConfigModule = require('../configModule');

      // Act
      const jobsPath = ConfigModule.getJobsPath();

      // Assert
      expect(jobsPath).toContain('config/jobs');
    });

    test('should return standard jobs path when DATA_PATH is not set', () => {
      // Arrange
      delete process.env.DATA_PATH;
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      ConfigModule = require('../configModule');

      // Act
      const jobsPath = ConfigModule.getJobsPath();

      // Assert
      expect(jobsPath).toContain('jobs');
      expect(jobsPath).not.toContain('config/jobs');
    });
  });

  describe('Event Emission', () => {
    beforeEach(() => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));
      ConfigModule = require('../configModule');
    });

    test('should emit change event when config is updated', (done) => {
      // Arrange
      const newConfig = { ...defaultTemplate, plexUrl: 'http://updated:32400' };

      ConfigModule.on('change', () => {
        // Assert
        expect(ConfigModule.getConfig().plexUrl).toBe('http://updated:32400');
        done();
      });

      // Act
      ConfigModule.updateConfig(newConfig);
    });

    test('should support onConfigChange listener registration', (done) => {
      // Arrange
      const newConfig = { ...defaultTemplate, plexUrl: 'http://updated:32400' };

      ConfigModule.onConfigChange(() => {
        // Assert
        expect(ConfigModule.getConfig().plexUrl).toBe('http://updated:32400');
        done();
      });

      // Act
      ConfigModule.updateConfig(newConfig);
    });

    test('should emit change event when writing custom cookies', () => {
      // Arrange
      const changeListener = jest.fn();
      ConfigModule.on('change', changeListener);

      // Act
      ConfigModule.writeCustomCookiesFile(Buffer.from('cookies'));

      // Assert
      expect(changeListener).toHaveBeenCalled();
    });

    test('should emit change event when deleting custom cookies', () => {
      // Arrange
      fs.existsSync.mockReturnValue(true);
      const changeListener = jest.fn();
      ConfigModule.on('change', changeListener);

      // Act
      ConfigModule.deleteCustomCookiesFile();

      // Assert
      expect(changeListener).toHaveBeenCalled();
    });
  });

  describe('Error Handling', () => {
    test('should handle file watcher errors gracefully', (done) => {
      // Arrange
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      let watchCallback;
      fs.watch.mockImplementation((path, callback) => {
        watchCallback = callback;
        return { close: jest.fn(), on: jest.fn() };
      });

      ConfigModule = require('../configModule');

      // Simulate invalid JSON in config file
      fs.readFileSync.mockReturnValue('{ invalid json');

      // Act
      watchCallback('change');

      // Wait for debounce timer
      setTimeout(() => {
        // Assert
        expect(logger.error).toHaveBeenCalledWith(
          expect.objectContaining({ err: expect.any(Error) }),
          'Error processing config file change'
        );
        done();
      }, 150);
    });

    test('should handle unexpected df output', async () => {
      // Arrange
      const mockExecFile = jest.fn().mockResolvedValue({
        stdout: 'unexpected single line'
      });
      util.promisify.mockReturnValue(mockExecFile);
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(defaultTemplate));

      ConfigModule = require('../configModule');

      // Act
      const status = await ConfigModule.getStorageStatus();

      // Assert
      expect(status).toBeNull();
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('Jellyfin and Emby config fields', () => {
    const templateWithMediaServers = {
      ...defaultTemplate,
      jellyfinEnabled: false,
      jellyfinUrl: '',
      jellyfinApiKey: '',
      jellyfinUserId: '',
      jellyfinVideoLibraryIds: '',
      embyEnabled: false,
      embyUrl: '',
      embyApiKey: '',
      embyUserId: '',
      embyVideoLibraryIds: '',
    };

    beforeEach(() => {
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify(templateWithMediaServers));
    });

    test('getConfig() returns Jellyfin fields with defaults when not set', () => {
      ConfigModule = require('../configModule');
      const config = ConfigModule.getConfig();

      expect(config.jellyfinEnabled).toBe(false);
      expect(config.jellyfinUrl).toBe('');
      expect(config.jellyfinApiKey).toBe('');
      expect(config.jellyfinUserId).toBe('');
      expect(config.jellyfinVideoLibraryIds).toBe('');
    });

    test('getConfig() returns Emby fields with defaults when not set', () => {
      ConfigModule = require('../configModule');
      const config = ConfigModule.getConfig();

      expect(config.embyEnabled).toBe(false);
      expect(config.embyUrl).toBe('');
      expect(config.embyApiKey).toBe('');
      expect(config.embyUserId).toBe('');
      expect(config.embyVideoLibraryIds).toBe('');
    });

    test('updating jellyfinUrl is reflected in getConfig()', () => {
      ConfigModule = require('../configModule');
      const updated = { ...ConfigModule.getConfig(), jellyfinUrl: 'http://jellyfin.local:8096' };

      ConfigModule.updateConfig(updated);

      expect(ConfigModule.getConfig().jellyfinUrl).toBe('http://jellyfin.local:8096');
    });

    test('Jellyfin and Emby fields are merged from template into existing config that lacks them', () => {
      // Existing config without Jellyfin/Emby fields
      fs.readFileSync.mockImplementation((path) => {
        if (path.includes('config.json') && !path.includes('example')) {
          return JSON.stringify(defaultTemplate);
        }
        return JSON.stringify(templateWithMediaServers);
      });

      ConfigModule = require('../configModule');
      const config = ConfigModule.getConfig();

      expect(config.jellyfinEnabled).toBe(false);
      expect(config.embyEnabled).toBe(false);
      // Config should have been saved because fields were added
      expect(fs.writeFileSync).toHaveBeenCalled();
    });
  });
});
