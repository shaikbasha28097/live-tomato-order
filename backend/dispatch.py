import math
from sqlalchemy import and_
from sqlalchemy.orm import Session
from models import DeliveryAssignment, Driver, Order


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    return radius * 2 * math.asin(math.sqrt(a))


def assign_driver(db: Session, order: Order) -> DeliveryAssignment | None:
    from models import DriverLocation, Shop
    shop = db.get(Shop, order.shop_id)
    candidates = db.query(Driver).filter(Driver.is_online.is_(True)).all()
    ranked = []
    for driver in candidates:
        workload = db.query(DeliveryAssignment).join(Order).filter(
            DeliveryAssignment.driver_id == driver.id,
            Order.status.in_(["assigned", "picked_up", "out_for_delivery", "arrived"]),
        ).count()
        if workload >= 3:
            continue
        location = db.query(DriverLocation).filter(
            DriverLocation.driver_id == driver.id
        ).order_by(DriverLocation.recorded_at.desc()).first()
        if not location:
            continue
        distance = haversine_km(location.latitude, location.longitude, shop.latitude, shop.longitude)
        score = distance + workload * 1.8 - min(driver.rating, 5.0) * 0.15
        ranked.append((score, driver))
    if not ranked:
        return None
    ranked.sort(key=lambda item: item[0])
    assignment = DeliveryAssignment(order_id=order.id, driver_id=ranked[0][1].id)
    db.add(assignment)
    db.flush()
    return assignment

