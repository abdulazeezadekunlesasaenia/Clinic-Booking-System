module.exports = (sequelize, DataTypes) => {
  const Availability = sequelize.define(
    'Availability',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      providerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      // 0 = Sunday, 1 = Monday, ... 6 = Saturday (UTC calendar).
      dayOfWeek: {
        type: DataTypes.INTEGER,
        allowNull: false,
        validate: {
          min: 0,
          max: 6,
        },
      },
      // TIME WITHOUT TIME ZONE, interpreted as UTC wall-clock time.
      startTime: {
        type: DataTypes.TIME,
        allowNull: false,
      },
      endTime: {
        type: DataTypes.TIME,
        allowNull: false,
      },
    },
    {
      tableName: 'availabilities',
    }
  );

  Availability.associate = ({ User }) => {
    Availability.belongsTo(User, { foreignKey: 'providerId', as: 'provider' });
  };

  return Availability;
};
