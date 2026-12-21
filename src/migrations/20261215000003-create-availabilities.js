'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('availabilities', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      providerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      // 0 = Sunday ... 6 = Saturday in UTC.
      dayOfWeek: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      // TIME WITHOUT TIME ZONE: "HH:mm" UTC wall-clock time.
      startTime: {
        type: Sequelize.TIME,
        allowNull: false,
      },
      endTime: {
        type: Sequelize.TIME,
        allowNull: false,
      },
      createdAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updatedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
    });

    await queryInterface.addIndex('availabilities', ['providerId', 'dayOfWeek'], {
      name: 'availabilities_provider_day_idx',
    });

    await queryInterface.sequelize.query(
      'ALTER TABLE "availabilities" ADD CONSTRAINT "availabilities_day_of_week_check" CHECK ("dayOfWeek" BETWEEN 0 AND 6);'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "availabilities" ADD CONSTRAINT "availabilities_time_range_check" CHECK ("endTime" > "startTime");'
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('availabilities', {});
  },
};
