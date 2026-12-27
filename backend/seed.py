from datetime import datetime
from sqlalchemy.orm import Session

from models import (
    ActivityLog,
    Address,
    Category,
    Customer,
    Product,
    Restaurant,
    Rider,
    RiderLocation,
    Seller,
    User,
    UserRole,
)
from security import hash_password


CATEGORIES_SEED = [
    ("Biryani", "/images/biryani.jpg"),
    ("Pizzas", "/images/pizza.jpg"),
    ("Burgers", "/images/burger.jpg"),
    ("Momos", "/images/momos.jpg"),
    ("Cakes", "/images/cake.jpg"),
    ("Ice Cream", "/images/icecream.jpg"),
    ("South Indian", "/images/dosa.svg"),
    ("Chinese", "/images/noodles.svg"),
    ("North Indian", "/images/curry.svg"),
    ("Rolls", "/images/rolls.svg"),
    ("Healthy", "/images/salad.svg"),
    ("Beverages", "/images/shake.svg"),
]

RESTAURANTS_SEED = [
    {
        "owner_email": "seller@swiftcart.in",
        "owner_name": "Imran Khan",
        "owner_phone": "9000000010",
        "business_name": "Nizam Royal Foods Pvt Ltd",
        "name": "Nizam's Royal Biryani",
        "description": "Authentic slow-cooked Hyderabadi dum biryani sealed in copper handis.",
        "category_name": "Biryani",
        "cuisines": "Biryani, Hyderabadi, North Indian, Kebabs",
        "address": "Plot 12, Road No. 36, Jubilee Hills, Hyderabad",
        "locality": "Jubilee Hills",
        "city": "Hyderabad",
        "image_url": "/images/biryani.jpg",
        "lat": 17.4342,
        "lng": 78.4145,
        "rating": 4.6,
        "cost_for_two": 450,
        "prep_time_mins": 20,
        "offer_headline": "50% OFF UPTO ₹100",
        "is_pure_veg": False,
        "products": [
            ("Hyderabadi Chicken Dum Biryani", "Biryani", "Saffron basmati rice layered with marinated chicken, birista & raita.", 279, False, True, "/images/biryani.jpg"),
            ("Subz Zafrani Dum Biryani", "Biryani", "Aromatic vegetables & paneer cooked slowly on dum with whole spices.", 229, True, True, "/images/biryani.jpg"),
            ("Royal Mutton Dum Biryani", "Biryani", "Tender bone-in mutton sealed inside handi with fragrant ghee rice.", 389, False, True, "/images/biryani.jpg"),
            ("Paneer Tikka Masala Handi", "North Indian", "Char-grilled cottage cheese in velvety tomato-cashew gravy.", 259, True, False, "/images/curry.svg"),
        ],
    },
    {
        "owner_email": "pizza@swiftcart.in",
        "owner_name": "Rohan Mehta",
        "owner_phone": "9000000011",
        "business_name": "Firewood Artisan Kitchens",
        "name": "Firewood Pizza Co.",
        "description": "Hand-stretched sourdough wood-fired pizzas and artisan bakery treats.",
        "category_name": "Pizzas",
        "cuisines": "Pizzas, Italian, Desserts, Beverages",
        "address": "Road No. 45, Jubilee Hills, Hyderabad",
        "locality": "Jubilee Hills",
        "city": "Hyderabad",
        "image_url": "/images/pizza.jpg",
        "lat": 17.4285,
        "lng": 78.4042,
        "rating": 4.5,
        "cost_for_two": 500,
        "prep_time_mins": 22,
        "offer_headline": "ITEMS AT ₹129",
        "is_pure_veg": False,
        "products": [
            ("Classic Margherita Pizza", "Pizzas", "Buffalo mozzarella, San Marzano tomato sauce & fresh basil.", 249, True, True, "/images/pizza.jpg"),
            ("Smoky Peri-Peri Paneer Pizza", "Pizzas", "Spicy peri-peri paneer, caramelized onions & molten cheese.", 329, True, True, "/images/pizza.jpg"),
            ("Belgian Dark Truffle Pastry", "Cakes", "Glossy 70% dark chocolate ganache slice.", 149, True, True, "/images/cake.jpg"),
            ("Iced Hazelnut Cold Coffee", "Beverages", "Chilled espresso blended with velvety hazelnut milk.", 149, True, False, "/images/shake.svg"),
        ],
    },
    {
        "owner_email": "burger@swiftcart.in",
        "owner_name": "Kiran Reddy",
        "owner_phone": "9000000012",
        "business_name": "Craft Labs Foods",
        "name": "Burger Craft Lab",
        "description": "Crispy gourmet brioche burgers, loaded fries & handmade momos.",
        "category_name": "Burgers",
        "cuisines": "Burgers, Momos, American, Fast Food",
        "address": "Cyber Towers Road, Madhapur, Hyderabad",
        "locality": "Madhapur",
        "city": "Hyderabad",
        "image_url": "/images/burger.jpg",
        "lat": 17.4410,
        "lng": 78.3960,
        "rating": 4.4,
        "cost_for_two": 350,
        "prep_time_mins": 16,
        "offer_headline": "₹125 OFF ABOVE ₹249",
        "is_pure_veg": False,
        "products": [
            ("Crispy Double Cheese Burger", "Burgers", "Double crunchy patties, melted cheddar & toasted brioche bun.", 189, True, True, "/images/burger.jpg"),
            ("Nashville Hot Chicken Burger", "Burgers", "Fiery crispy chicken breast with crunchy slaw & ranch.", 239, False, True, "/images/burger.jpg"),
            ("Steamed Veg Darjeeling Momos", "Momos", "Hand-folded juicy dumplings with fiery red garlic chutney.", 149, True, True, "/images/momos.jpg"),
            ("Paneer Tikka Kathi Roll", "Rolls", "Smoky tandoori paneer & mint chutney in flaky paratha.", 169, True, False, "/images/rolls.svg"),
        ],
    },
    {
        "owner_email": "gelato@swiftcart.in",
        "owner_name": "Ananya Sharma",
        "owner_phone": "9000000013",
        "business_name": "Velvet Scoop Studio",
        "name": "Velvet Crumb & Gelato",
        "description": "Pure veg celebration cakes, artisan gelato sundaes & South Indian specials.",
        "category_name": "Cakes",
        "cuisines": "Cakes, Ice Cream, Desserts, South Indian",
        "address": "Film Nagar Main Road, Hyderabad",
        "locality": "Film Nagar",
        "city": "Hyderabad",
        "image_url": "/images/cake.jpg",
        "lat": 17.4209,
        "lng": 78.4119,
        "rating": 4.8,
        "cost_for_two": 300,
        "prep_time_mins": 15,
        "offer_headline": "FREE DELIVERY",
        "is_pure_veg": True,
        "products": [
            ("Belgian Chocolate Truffle Cake (500g)", "Cakes", "Rich eggless dark chocolate celebration cake.", 549, True, True, "/images/cake.jpg"),
            ("Triple Scoop Belgian Sundae", "Ice Cream", "Chocolate, strawberry & vanilla gelato in waffle bowl.", 219, True, True, "/images/icecream.jpg"),
            ("Ghee Karam Masala Dosa", "South Indian", "Crisp ghee-roasted dosa with podi & 3 chutneys.", 129, True, True, "/images/dosa.svg"),
            ("Herb Paneer Quinoa Bowl", "Healthy", "520 kcal • 26g protein balanced fresh Buddha bowl.", 269, True, False, "/images/salad.svg"),
        ],
    },
    {
        "owner_email": "wok@swiftcart.in",
        "owner_name": "Vikram Patel",
        "owner_phone": "9000000014",
        "business_name": "Wok & Momo Express",
        "name": "Himalayan Momo Hub",
        "description": "High-flame wok noodles and steaming Tibetan momos delivered hot.",
        "category_name": "Momos",
        "cuisines": "Momos, Chinese, Asian, Noodles",
        "address": "Street 4, Banjara Hills, Hyderabad",
        "locality": "Banjara Hills",
        "city": "Hyderabad",
        "image_url": "/images/momos.jpg",
        "lat": 17.4190,
        "lng": 78.4310,
        "rating": 4.5,
        "cost_for_two": 260,
        "prep_time_mins": 18,
        "offer_headline": "40% OFF UPTO ₹80",
        "is_pure_veg": False,
        "products": [
            ("Paneer Tikka Kurkure Momos", "Momos", "Golden crunchy momos with spiced paneer & creamy dip.", 169, True, True, "/images/momos.jpg"),
            ("Street Style Veg Hakka Noodles", "Chinese", "High-flame tossed noodles with crisp bell peppers & soy glaze.", 199, True, True, "/images/noodles.svg"),
            ("Chilli Garlic Chicken Noodles", "Chinese", "Fiery wok-charred noodles with crispy garlic & chicken.", 239, False, False, "/images/noodles.svg"),
        ],
    },
    {
        "owner_email": "scoop@swiftcart.in",
        "owner_name": "Meera Nair",
        "owner_phone": "9000000015",
        "business_name": "Frost & Scoop Gelato LLP",
        "name": "Frost & Scoop Gelato",
        "description": "Small-batch Italian gelato, thick shakes and waffles.",
        "category_name": "Ice Cream",
        "cuisines": "Ice Cream, Desserts, Beverages",
        "address": "Road No. 10, Jubilee Hills, Hyderabad",
        "locality": "Jubilee Hills",
        "city": "Hyderabad",
        "image_url": "/images/icecream.jpg",
        "lat": 17.4328,
        "lng": 78.4061,
        "rating": 4.7,
        "cost_for_two": 280,
        "prep_time_mins": 14,
        "offer_headline": "BUY 1 GET 1",
        "is_pure_veg": True,
        "products": [
            ("Belgian Fudge Waffle Sundae", "Ice Cream", "Warm waffle bowl with dark chocolate & vanilla gelato.", 229, True, True, "/images/icecream.jpg"),
            ("Classic Cold Coffee Thick Shake", "Beverages", "Creamy iced coffee swirl topped with cocoa.", 169, True, True, "/images/shake.svg"),
        ],
    },
]


def seed_database(db: Session) -> None:
    # Seed categories idempotently
    cat_map: dict[str, Category] = {}
    for name, img in CATEGORIES_SEED:
        cat = db.query(Category).filter(Category.name == name).first()
        if not cat:
            cat = Category(name=name, image_url=img)
            db.add(cat)
            db.flush()
        cat_map[name] = cat

    # Seed Admin
    admin = db.query(User).filter(User.email == "admin@swiftcart.in").first()
    if not admin:
        admin = User(
            email="admin@swiftcart.in",
            phone="9000000001",
            password_hash=hash_password("Admin@1234"),
            full_name="Platform Admin",
            role=UserRole.admin,
            phone_verified=True,
        )
        db.add(admin)

    # Seed Customer
    cust_user = db.query(User).filter(User.email == "customer@swiftcart.in").first()
    if not cust_user:
        cust_user = User(
            email="customer@swiftcart.in",
            phone="9000000002",
            password_hash=hash_password("Customer@1234"),
            full_name="Aarav Kumar",
            role=UserRole.customer,
            phone_verified=True,
        )
        db.add(cust_user)
        db.flush()
        cust = Customer(
            user_id=cust_user.id,
            default_address="Plot 42, Road No. 36, Jubilee Hills, Hyderabad 500033",
        )
        db.add(cust)
        db.flush()
        db.add(Address(
            customer_id=cust.id,
            label="Home",
            line1="Plot 42, Road No. 36, Jubilee Hills, Hyderabad 500033",
            city="Hyderabad",
            pincode="500033",
            latitude=17.4319,
            longitude=78.4092,
            is_default=True,
        ))
        db.add(Address(
            customer_id=cust.id,
            label="Work",
            line1="Tower B, Cyber Gateway, HITEC City, Hyderabad 500081",
            city="Hyderabad",
            pincode="500081",
            latitude=17.4483,
            longitude=78.3804,
            is_default=False,
        ))

    # Seed Verified Online Rider
    rider_user = db.query(User).filter(User.email == "rider@swiftcart.in").first()
    if not rider_user:
        rider_user = User(
            email="rider@swiftcart.in",
            phone="9000000003",
            password_hash=hash_password("Rider@1234"),
            full_name="Ravi Kumar",
            role=UserRole.rider,
            phone_verified=True,
        )
        db.add(rider_user)
        db.flush()
        rider = Rider(
            user_id=rider_user.id,
            personal_address="Yousufguda, Jubilee Hills, Hyderabad",
            vehicle_type="scooter",
            vehicle_reg_number="TS 09 EH 4412",
            driving_licence="TS09-2021-88412",
            is_online=True,
            is_verified=True,
            rating=4.92,
            total_deliveries=12,
            total_earnings=1284.0,
            last_latitude=17.4332,
            last_longitude=78.4110,
            last_ping_at=datetime.utcnow(),
        )
        db.add(rider)
        db.flush()
        db.add(RiderLocation(
            rider_id=rider.id,
            latitude=17.4332,
            longitude=78.4110,
            heading=45.0,
        ))

    # Seed Sellers, Restaurants & Products
    for item in RESTAURANTS_SEED:
        existing_rest = db.query(Restaurant).filter(Restaurant.name == item["name"]).first()
        if existing_rest:
            continue
        owner = db.query(User).filter(User.email == item["owner_email"]).first()
        if not owner:
            owner = User(
                email=item["owner_email"],
                phone=item["owner_phone"],
                password_hash=hash_password("Seller@1234"),
                full_name=item["owner_name"],
                role=UserRole.seller,
                phone_verified=True,
            )
            db.add(owner)
            db.flush()
        seller = db.query(Seller).filter(Seller.user_id == owner.id).first()
        if not seller:
            seller = Seller(
                user_id=owner.id,
                business_name=item["business_name"],
                fssai_number=f"1362401100{item['owner_phone'][-4:]}",
                is_verified=True,
            )
            db.add(seller)
            db.flush()
        rest = Restaurant(
            seller_id=seller.id,
            name=item["name"],
            description=item["description"],
            category_name=item["category_name"],
            cuisines=item["cuisines"],
            address=item["address"],
            locality=item["locality"],
            city=item["city"],
            image_url=item["image_url"],
            latitude=item["lat"],
            longitude=item["lng"],
            rating=item["rating"],
            cost_for_two=item["cost_for_two"],
            prep_time_mins=item["prep_time_mins"],
            offer_headline=item["offer_headline"],
            is_pure_veg=item["is_pure_veg"],
            is_open=True,
            is_verified=True,
        )
        db.add(rest)
        db.flush()
        for p_name, p_cat, p_desc, p_price, p_veg, p_best, p_img in item["products"]:
            db.add(Product(
                restaurant_id=rest.id,
                category_id=cat_map.get(p_cat).id if p_cat in cat_map else None,
                category_name=p_cat,
                name=p_name,
                description=p_desc,
                price=p_price,
                stock=30,
                image_url=p_img,
                is_veg=p_veg,
                is_bestseller=p_best,
                is_available=True,
                rating=4.6 if p_best else 4.3,
            ))

    if not db.query(ActivityLog).first():
        db.add(ActivityLog(
            role="system",
            action="database_seeded",
            entity_type="system",
            details="Initial restaurants, menus, verified rider, customer, and admin created.",
        ))
    db.commit()
