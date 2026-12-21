module.exports = (sequelize, DataTypes) => {
  const Booking = sequelize.define(
    'Booking',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      customerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      providerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      serviceId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      startAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      endAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      status: {
        type: DataTypes.ENUM('pending', 'confirmed', 'cancelled', 'completed'),
        allowNull: false,
        defaultValue: 'pending',
        validate: {
          isIn: [['pending', 'confirmed', 'cancelled', 'completed']],
        },
      },
    },
    {
      tableName: 'bookings',
    }
  );

  Booking.associate = ({ User, Service }) => {
    Booking.belongsTo(User, { foreignKey: 'customerId', as: 'customer' });
    Booking.belongsTo(User, { foreignKey: 'providerId', as: 'provider' });
    Booking.belongsTo(Service, { foreignKey: 'serviceId', as: 'service' });
  };

  return Booking;
};
