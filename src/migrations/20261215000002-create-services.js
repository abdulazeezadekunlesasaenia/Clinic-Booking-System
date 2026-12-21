'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('services', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      name: {
        type: Sequelize.STRING(120),
        allowNull: false,
      },
      durationMinutes: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      price: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      providerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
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

    await queryInterface.addIndex('services', ['providerId'], {
      name: 'services_provider_id_idx',
    });

    await queryInterface.sequelize.query(
      'ALTER TABLE "services" ADD CONSTRAINT "services_duration_check" CHECK ("durationMinutes" BETWEEN 1 AND 1440);'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "services" ADD CONSTRAINT "services_price_check" CHECK ("price" >= 0);'
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('services', {});
  },
};
