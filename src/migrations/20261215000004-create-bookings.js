'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('bookings', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      customerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      providerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      serviceId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'services', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      startAt: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      endAt: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('pending', 'confirmed', 'cancelled', 'completed'),
        allowNull: false,
        defaultValue: 'pending',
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

    // Supports the overlap query and free-slot lookup for a provider.
    await queryInterface.addIndex('bookings', ['providerId', 'startAt', 'endAt'], {
      name: 'bookings_provider_time_idx',
    });
    // Supports a customer's own booking list.
    await queryInterface.addIndex('bookings', ['customerId', 'startAt'], {
      name: 'bookings_customer_time_idx',
    });
    // Supports service deletion checks and service reporting.
    await queryInterface.addIndex('bookings', ['serviceId'], {
      name: 'bookings_service_id_idx',
    });
    await queryInterface.addIndex('bookings', ['status'], {
      name: 'bookings_status_idx',
    });

    await queryInterface.sequelize.query(
      'ALTER TABLE "bookings" ADD CONSTRAINT "bookings_time_range_check" CHECK ("endAt" > "startAt");'
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('bookings', {});
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_bookings_status";');
  },
};
